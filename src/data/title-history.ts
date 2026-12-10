import { type Anime } from "./anime";
import { gql } from "./anilist/client";
import { MEDIA_CARD, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";

/**
 * One title's story for its owner, newest first, from their AniList list activity: episodes and chapters logged,
 * starts, finishes, drops and rewatches. AniList does not keep score changes as activity, so ratings are not part of
 * it. Deleting an activity on AniList takes it out of here too.
 */
export type HistoryKind = "rated" | "rating" | "started" | "completed" | "dropped" | "liked" | "unliked" | "episode";
export type HistoryEntry = {
  id: string;
  kind: HistoryKind;
  at: string;
  label: string;
  /** For a rating change, the score before and after. For an episode range, the first episode is `from`. */
  from?: number;
  to?: number;
  imported?: boolean;
  undone?: boolean;
  /** Part of a rewatch or reread. */
  rewatch?: boolean;
  sessionSequence?: number;
  dateOnly?: boolean;
  /** The AniList activity it came from, for deleting it. */
  activityId?: number;
};

/** "Watched episode 5", "Watched episodes 1–5", and the rewatch and manga wordings. */
export function episodeLabel(from: number | null | undefined, to: number, rewatch = false, manga = false) {
  const first = from != null && from > 0 && from < to ? from : null;
  const unit = manga ? "chapter" : "episode";
  return `${rewatch ? manga ? "Reread" : "Rewatched" : manga ? "Read" : "Watched"} ${first != null ? `${unit}s ${first}–${to}` : `${unit} ${to}`}`;
}

export type ListActivityRow = { id: number; status?: string | null; progress?: string | null; createdAt?: number | null; media?: MediaRow | null } | null;

/** One AniList list activity as a history entry, or null for the ones that say nothing about watching ("plans to watch"). */
export function historyFromActivity(row: ListActivityRow, manga = false): HistoryEntry | null {
  if (!row?.id || !row.status) return null;
  const status = row.status.toLowerCase();
  const base = { id: `activity-${row.id}`, at: new Date((row.createdAt ?? 0) * 1000).toISOString(), activityId: row.id };
  // "rewatched episode" and "reread chapter"; a plain "read chapter" also starts with "re".
  const rewatch = /^re(watch|read)/.test(status);
  if (status.includes("episode") || status.includes("chapter")) {
    const numbers = (row.progress ?? "").split("-").map((part) => Number(part.trim())).filter((value) => Number.isInteger(value) && value > 0);
    const to = numbers.at(-1);
    if (to == null) return null;
    const from = numbers.length > 1 ? numbers[0] : undefined;
    return { ...base, kind: "episode", from, to, rewatch: rewatch || undefined, label: episodeLabel(from, to, rewatch, manga) };
  }
  if (status === "completed") return { ...base, kind: "completed", label: "Completed" };
  if (status === "rewatched" || status === "reread") return { ...base, kind: "completed", rewatch: true, label: status === "reread" ? "Finished a reread" : "Finished a rewatch" };
  if (status === "dropped") return { ...base, kind: "dropped", label: "Dropped" };
  if (status === "watching" || status === "reading") return { ...base, kind: "started", label: status === "reading" ? "Started reading" : "Started watching" };
  return null;
}

const ACTIVITY_QUERY = `query ($userId: Int, $mediaId: Int, $since: Int, $until: Int, $page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    activities(userId: $userId, mediaId: $mediaId, type_in: [ANIME_LIST, MANGA_LIST], createdAt_greater: $since, createdAt_lesser: $until, sort: ID_DESC) {
      ... on ListActivity { id status progress createdAt media { ${MEDIA_CARD} } }
    }
  }
}`;

/** A member's list activity, newest first, for one title and/or a time range (seconds). At most `maxPages` of 50. */
export async function fetchListActivity(options: { userId: string; mediaId?: number; since?: number; until?: number; maxPages?: number }): Promise<{ row: NonNullable<ListActivityRow>; media: Anime | null }[]> {
  const out: { row: NonNullable<ListActivityRow>; media: Anime | null }[] = [];
  for (let page = 1; page <= (options.maxPages ?? 6); page++) {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; activities: ListActivityRow[] } }>(ACTIVITY_QUERY, {
      userId: Number(options.userId), mediaId: options.mediaId, since: options.since, until: options.until, page,
    }, { auth: true });
    for (const row of data.Page.activities) {
      if (!row?.id) continue;
      const [media] = row.media ? rememberMedia([row.media]) : [null];
      out.push({ row, media: media ?? null });
    }
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return out;
}

/** One page (50) of a member's list activity, newest first: the profile's Diary reads it a page at a time. */
export async function fetchListActivityPage(userId: string, page: number, range?: { since?: number; until?: number }): Promise<{ rows: { row: NonNullable<ListActivityRow>; media: Anime | null }[]; hasMore: boolean }> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; activities: ListActivityRow[] } }>(ACTIVITY_QUERY, {
    userId: Number(userId), page, since: range?.since, until: range?.until,
  }, { auth: true });
  const rows = data.Page.activities.flatMap((row) => {
    if (!row?.id) return [];
    const [media] = row.media ? rememberMedia([row.media]) : [null];
    return [{ row, media: media ?? null }];
  });
  return { rows, hasMore: data.Page.pageInfo.hasNextPage };
}

export async function loadTitleHistory(userId: string, mediaId: number): Promise<HistoryEntry[]> {
  const rows = await fetchListActivity({ userId, mediaId });
  return rows.flatMap(({ row, media }) => historyFromActivity(row, media?.kind === "manga") ?? []);
}
