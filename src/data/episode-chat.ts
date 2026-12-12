import type { MediaKind } from "./anime";
import { gql } from "./anilist/client";
import { mapReply, mapUser, saveReply, type FeedReply, type FeedUser } from "./anilist/activity";

/**
 * Discussions use replies on AniList list activity. Manga requires explicit chapter tags. For anime,
 * a reply belongs to episode N when:
 *   - it names the episode at its start ("Ep 10: …", "Episode 10 was…", "watched episode 10"). Besto Friendo writes
 *     this tag on every message sent from the chat, which keeps it findable after the show stops airing; or
 *   - it was written between episode N's broadcast and episode N+1's, on the activity of a member who had reached
 *     episode N (the activity's range ends at N or later), and that member is not rewatching.
 * Everything else on those activities is left out: talk about other episodes, or replies we cannot place.
 *
 * AniList allows about 30 requests a minute and is under heavy load, so a chat reads at most a few pages of the show's newest activities
 * that have replies (50 a page, with their replies, in one request each), and pages are reused for two minutes
 * (CHAT_CACHE_MS) through the client's read cache, which also shares requests already in flight. For an airing show that is nearly everyone who watched this
 * week; for older episodes it is a sample. The screen says so.
 */

export type EpisodeMessage = FeedReply & {
  episode: number;
  /** The list activity the reply is on: whose watch it is, and the thread a reply to it joins. */
  thread: { activityId: string; owner: FeedUser; progress: string | null };
};

export type EpisodeWindow = { from: number; to: number | null };

export type EpisodeChatPage = {
  messages: EpisodeMessage[];
  /** When the episode aired and the next one did (seconds), or null when AniList has no schedule for it. */
  window: EpisodeWindow | null;
  /** Activities read so far, and whether AniList has more. */
  scanned: number;
  hasMore: boolean;
  page: number;
};

/** The episode a reply names at its start, if any: "Ep 10", "Episode 10:", "**EP 10**", "watched episode 10". */
export function taggedEpisode(text: string, kind: MediaKind = "anime"): number | null {
  const match = kind === "manga"
    ? /^\s*(?:\*\*|__)?\s*(?:(?:re)?read\s+)?ch(?:apters?|ap)?\.?\s*#?\s*(\d{1,4})\b(?!\s*[-–—~.,&/]\s*\d)/i.exec(text)
    : /^\s*(?:\*\*|__)?\s*(?:(?:re)?watched\s+)?ep(?:isode|s)?\.?\s*#?\s*(\d{1,4})\b/i.exec(text);
  const value = match ? Number(match[1]) : NaN;
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** The tag a chat message is sent with, unless the member already wrote one for this episode. */
export function withEpisodeTag(text: string, episode: number, kind: MediaKind = "anime"): string {
  const trimmed = text.trim();
  return taggedEpisode(trimmed, kind) === episode ? trimmed : `${kind === "manga" ? "Ch" : "Ep"} ${episode}: ${trimmed}`;
}

/** The message as the chat shows it: the tag is already the chat's own heading. */
export function withoutEpisodeTag(text: string, episode: number, kind: MediaKind = "anime"): string {
  if (taggedEpisode(text, kind) !== episode) return text;
  return text.replace(/^\s*(?:\*\*|__)?\s*(?:ep(?:isode|s)?|ch(?:apters?|ap)?)\.?\s*#?\s*\d{1,4}\s*(?:\*\*|__)?\s*[:\-–—·|]?\s*/i, "") || text;
}

/** The last episode a list activity's progress reaches: "9 - 10" → 10, "7" → 7, none → null. */
export function progressTop(progress: string | null | undefined): number | null {
  const numbers = (progress ?? "").match(/\d+/g);
  return numbers ? Number(numbers[numbers.length - 1]) : null;
}

/** Which episode a reply belongs to, by the rules at the top of this file; null when it cannot be placed. */
export function replyEpisode(
  reply: { text: string; createdAt: number },
  activity: { status: string | null; progress: string | null },
  episode: number,
  window: EpisodeWindow | null,
  kind: MediaKind = "anime",
): number | null {
  const tagged = taggedEpisode(reply.text, kind);
  if (tagged != null) return tagged;
  if (kind === "manga" || !window || /re(watch|read)/i.test(activity.status ?? "")) return null;
  if (reply.createdAt < window.from || (window.to != null && reply.createdAt >= window.to)) return null;
  const top = progressTop(activity.progress);
  return top != null && top >= episode ? episode : null;
}

const USER = `id name avatar { large medium }`;
const PAGE_SIZE = 50;

type ReplyRow = { id: number; activityId: number; text?: string | null; createdAt: number; likeCount: number; isLiked?: boolean | null; user?: { id: number; name: string; avatar?: { large?: string | null; medium?: string | null } | null } | null };
type ActivityRow = { id?: number; status?: string | null; progress?: string | null; user?: ReplyRow["user"]; replies?: (ReplyRow | null)[] | null } | null;

/** Chat pages are reused for two minutes: going back and forth between episodes asks AniList once. */
const CHAT_CACHE_MS = 2 * 60_000;
/** Broadcast times hardly move; ten minutes still notices the next episode airing. */
const SCHEDULE_CACHE_MS = 10 * 60_000;

/** Episode N's broadcast and the next one's, from AniList's schedule. */
export function loadEpisodeWindow(mediaId: number, episode: number, signal?: AbortSignal): Promise<EpisodeWindow | null> {
  return gql<{ Page: { airingSchedules: ({ episode: number; airingAt: number } | null)[] } }>(
    `query ($mediaId: Int, $episodes: [Int]) { Page(perPage: 2) { airingSchedules(mediaId: $mediaId, episode_in: $episodes) { episode airingAt } } }`,
    { mediaId, episodes: [episode, episode + 1] },
    { signal, auth: false, cacheMs: SCHEDULE_CACHE_MS },
  ).then((data) => {
    const now = Date.now() / 1000;
    const at = (n: number) => data.Page.airingSchedules.find((row) => row?.episode === n)?.airingAt ?? null;
    const from = at(episode);
    if (from == null || from > now) return null;
    const next = at(episode + 1);
    return { from, to: next != null && next <= now ? next : null };
  });
}

/**
 * One page of the show's activities that have replies, sorted into episode N's messages. With a schedule, only
 * activities touched since episode N aired can hold its live talk, so the rest are not read.
 */
export async function loadEpisodeChatPage(mediaId: number, episode: number, options: { kind?: MediaKind; page: number; following: boolean; window: EpisodeWindow | null; signal?: AbortSignal }): Promise<EpisodeChatPage> {
  const { page, following, window, signal } = options;
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; activities: ActivityRow[] } }>(
    // Note: asking for type ANIME_LIST together with mediaId makes AniList fail; a media's activities are list ones anyway.
    `query ($mediaId: Int, $page: Int, $perPage: Int, $following: Boolean, $since: Int) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage }
      activities(mediaId: $mediaId, hasReplies: true, isFollowing: $following, createdAt_greater: $since, sort: [ID_DESC]) {
        ... on ListActivity { id status progress user { ${USER} } replies { id activityId text createdAt likeCount isLiked user { ${USER} } } }
      }
    } }`,
    { mediaId, page, perPage: PAGE_SIZE, following: following || undefined, since: window ? window.from - 1 : undefined },
    { signal, auth: true, cacheMs: CHAT_CACHE_MS },
  );
  const messages: EpisodeMessage[] = [];
  for (const activity of data.Page.activities) {
    if (!activity?.id) continue;
    const thread = { activityId: String(activity.id), owner: mapUser(activity.user ?? null), progress: activity.progress ?? null };
    for (const row of activity.replies ?? []) {
      if (!row) continue;
      const placed = replyEpisode({ text: row.text ?? "", createdAt: row.createdAt }, { status: activity.status ?? null, progress: activity.progress ?? null }, episode, window, options.kind);
      const reply = placed === episode ? mapReply(row) : null;
      if (reply) messages.push({ ...reply, episode, thread });
    }
  }
  return { messages, window, scanned: data.Page.activities.length, hasMore: data.Page.pageInfo.hasNextPage, page };
}

/** The member's own list activity for this show, the thread their chat messages go on; null when they have none. */
export async function findOwnActivity(userId: string, mediaId: number, signal?: AbortSignal): Promise<{ id: string; progress: string | null; status: string | null } | null> {
  const data = await gql<{ Page: { activities: ActivityRow[] } }>(
    `query ($userId: Int, $mediaId: Int) { Page(perPage: 1) { activities(userId: $userId, mediaId: $mediaId, sort: [ID_DESC]) { ... on ListActivity { id status progress } } } }`,
    { userId: Number(userId), mediaId },
    { signal, auth: true },
  );
  const row = data.Page.activities[0];
  return row?.id ? { id: String(row.id), progress: row.progress ?? null, status: row.status ?? null } : null;
}

/** Sends a chat message: a reply, tagged with the episode, on the given activity (the member's own, or the one they answer). */
export async function sendEpisodeMessage(activityId: string, episode: number, text: string, kind: MediaKind = "anime"): Promise<FeedReply> {
  return saveReply(activityId, withEpisodeTag(text, episode, kind));
}

/** Newest first, or most liked first with the newest breaking ties. */
export function sortEpisodeMessages(messages: EpisodeMessage[], order: "recent" | "top"): EpisodeMessage[] {
  const time = (row: EpisodeMessage) => Date.parse(row.createdAt);
  return [...messages].sort((a, b) => order === "top" ? b.likeCount - a.likeCount || time(b) - time(a) : time(b) - time(a));
}
