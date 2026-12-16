import { displayProgress } from "../activity-progress";
import { type Anime } from "../anime";
import { createKeyedCache } from "../keyed-cache";
import { gql, isTransientServerError, mutate, onAniListForget, type GqlOptions } from "./client";
import { MEDIA_CARD, type MediaRow } from "./media";
import { rememberMedia } from "./media-cache";

/**
 * AniList activities: the Socials feed. Three kinds come back from AniList and the app shows all three:
 *   - text: a status post, written in AniList markup (GIFs are img(url) with a pasted link),
 *   - list: an automatic "watched episode 3 of …" from someone's list,
 *   - message: a post on someone's profile, from another member.
 * Replies, likes and follows are AniList's own, so they show on anilist.co too.
 */
export type FeedUser = { id: string; name: string; avatar: string | null };

type PostBase = {
  id: string;
  /** Stable list key. */
  key: string;
  user: FeedUser;
  createdAt: string;
  likeCount: number;
  replyCount: number;
  liked: boolean;
  siteUrl: string | null;
  /**
   * The author's own first reply, when the thread opens with one: shown as part of the post (people often comment on
   * their own list update that way) and left out of the reply count and list. Text and list posts only.
   */
  authorNote?: AuthorNote | null;
};
export type AuthorNote = { id: string; text: string; createdAt: string };
export type TextPost = PostBase & { kind: "text"; text: string };
export type ListPost = PostBase & { kind: "list"; status: string; progress: string | null; media: Anime };
export type MessagePost = PostBase & { kind: "message"; text: string; recipient: FeedUser; private: boolean };
/** A forum thread, shown in Socials under the Forum Threads filter. `createdAt` is when it was last replied to. */
export type ThreadPost = PostBase & {
  kind: "thread"; title: string; text: string; categories: string[]; media: { id: number; kind: "anime" | "manga"; title: string }[];
  viewCount: number; replyUser: FeedUser | null; startedAt: string; locked: boolean;
};
export type FeedPost = TextPost | ListPost | MessagePost | ThreadPost;

export type FeedReply = { id: string; activityId: string; user: FeedUser; text: string; createdAt: string; likeCount: number; liked: boolean };

export type FeedScope = "following" | "global";
export type FeedFilter = "all" | "text" | "list" | "anime" | "manga" | "forum";
export type FeedPage = { posts: FeedPost[]; hasMore: boolean; page: number };
export type LikeTarget = "ACTIVITY" | "ACTIVITY_REPLY" | "THREAD" | "THREAD_COMMENT";

const USER = `id name avatar { large medium }`;
// AniList returns every reply here (there is no way to ask for just the first), so only the fields the note needs.
const FIRST_REPLY = `replies { id text createdAt user { id } }`;
const TEXT_ACTIVITY_FIELDS = `id type text createdAt likeCount replyCount isLiked siteUrl user { ${USER} } ${FIRST_REPLY}`;
const LIST_ACTIVITY_FIELDS = `id type status progress createdAt likeCount replyCount isLiked siteUrl user { ${USER} } media { ${MEDIA_CARD} } ${FIRST_REPLY}`;
export const MESSAGE_ACTIVITY_FIELDS = `id type message isPrivate createdAt likeCount replyCount isLiked siteUrl messenger { ${USER} } recipient { ${USER} }`;
const ACTIVITY = `
  ... on TextActivity { ${TEXT_ACTIVITY_FIELDS} }
  ... on ListActivity { ${LIST_ACTIVITY_FIELDS} }
  ... on MessageActivity { ${MESSAGE_ACTIVITY_FIELDS} }
`;
// The same, without each post's replies: AniList's Following query sometimes fails server-side when asked for every
// post's replies on a cold cache, so a failed Following page is asked for again in this lighter shape.
const ACTIVITY_LITE = `
  ... on TextActivity { ${TEXT_ACTIVITY_FIELDS.replace(FIRST_REPLY, "")} }
  ... on ListActivity { ${LIST_ACTIVITY_FIELDS.replace(FIRST_REPLY, "")} }
  ... on MessageActivity { ${MESSAGE_ACTIVITY_FIELDS} }
`;
export const REPLY = `id activityId text createdAt likeCount isLiked user { ${USER} }`;

type UserRow = { id: number; name: string; avatar?: { large?: string | null; medium?: string | null } | null } | null;
export type ActivityRow = {
  id: number; type: string; createdAt: number; likeCount: number; replyCount: number; isLiked?: boolean | null; siteUrl?: string | null;
  text?: string | null; status?: string | null; progress?: string | null; media?: MediaRow | null; user?: UserRow;
  message?: string | null; isPrivate?: boolean | null; messenger?: UserRow; recipient?: UserRow;
  replies?: ({ id: number; text?: string | null; createdAt: number; user?: { id: number } | null } | null)[] | null;
} | null;
export type ReplyRow = { id: number; activityId: number; text?: string | null; createdAt: number; likeCount: number; isLiked?: boolean | null; user?: UserRow } | null;

export const mapUser = (row: UserRow): FeedUser => ({
  id: String(row?.id ?? ""),
  name: row?.name ?? "AniList member",
  avatar: row?.avatar?.large ?? row?.avatar?.medium ?? null,
});

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/** An AniList activity as the app shows it; null for a kind the app does not know or one missing its title. */
export function mapActivity(row: ActivityRow): FeedPost | null {
  if (!row || !row.id) return null;
  const base: PostBase = {
    id: String(row.id), key: `activity:${row.id}`, user: mapUser(row.user ?? row.messenger ?? null), createdAt: iso(row.createdAt),
    likeCount: row.likeCount ?? 0, replyCount: row.replyCount ?? 0, liked: Boolean(row.isLiked), siteUrl: row.siteUrl ?? null,
  };
  const first = row.replies?.[0];
  const note: AuthorNote | null = first?.id && first.user?.id != null && row.user?.id != null && first.user.id === row.user.id && first.text?.trim()
    ? { id: String(first.id), text: first.text, createdAt: iso(first.createdAt) } : null;
  if (note) { base.authorNote = note; base.replyCount = Math.max(0, base.replyCount - 1); }
  if (row.type === "TEXT") return { ...base, kind: "text", text: row.text ?? "" };
  if (row.type === "MESSAGE") return { ...base, kind: "message", text: row.message ?? "", recipient: mapUser(row.recipient ?? null), private: Boolean(row.isPrivate) };
  if ((row.type === "ANIME_LIST" || row.type === "MANGA_LIST") && row.media) {
    const [media] = rememberMedia([row.media]);
    return { ...base, kind: "list", status: row.status ?? "", progress: row.progress ?? null, media };
  }
  return null;
}

export function mapReply(row: ReplyRow): FeedReply | null {
  if (!row || !row.id) return null;
  return { id: String(row.id), activityId: String(row.activityId), user: mapUser(row.user ?? null), text: row.text ?? "", createdAt: iso(row.createdAt), likeCount: row.likeCount ?? 0, liked: Boolean(row.isLiked) };
}

/** "Watched episode 3 - 4 of", "Completed", "Plans to read": the words before the title in a list post. */
export function listAction(post: ListPost, t: (key: string) => string = key => key): string {
  const status = post.status.trim();
  const words = status ? status[0].toUpperCase() + status.slice(1) : "Updated";
  const progress = displayProgress(post);
  return progress ? t(`${words} {n} of`).replace("{n}", progress) : t(words);
}

/** Plain text for previews and notifications. */
export function postSummary(post: FeedPost, t?: (key: string) => string): string {
  if (post.kind === "list") return `${listAction(post, t)} ${post.media.title}`;
  if (post.kind === "thread") return post.title;
  return post.text;
}

const PAGE_SIZE = 25;

function typeFilter(filter: FeedFilter): Record<string, unknown> {
  if (filter === "text") return { type: "TEXT" };
  if (filter === "list") return { type_in: ["ANIME_LIST", "MANGA_LIST"] };
  if (filter === "anime") return { type: "ANIME_LIST" };
  if (filter === "manga") return { type: "MANGA_LIST" };
  return {};
}

type ActivityPage = { Page: { pageInfo?: { hasNextPage?: boolean | null } | null; activities?: ActivityRow[] | null } | null };

function toPage(data: ActivityPage, page: number, excludeUserId?: string | null): FeedPage {
  if (!data?.Page) throw new Error("AniList returned an empty activity page. Please try again.");
  const posts = (data.Page.activities ?? []).flatMap((row) => mapActivity(row) ?? []);
  return {
    posts: excludeUserId ? posts.filter((post) => post.user.id !== excludeUserId) : posts,
    hasMore: Boolean(data.Page.pageInfo?.hasNextPage),
    page,
  };
}

/**
 * The Following or Global feed, newest first. Global follows AniList's own default: text posts, and list posts
 * people replied to, so the feed is not a wall of "watched episode 7". AniList counts your own activity as part of
 * Following, so pass `viewerId` to leave it out client-side (avoiding AniList's slow `isFollowing` + `userId_not`
 * query path): Following is for the people you follow, and You already shows yours.
 */
export async function fetchFeed(scope: FeedScope, filter: FeedFilter = "all", page = 1, signal?: AbortSignal, viewerId?: string | null, priority?: GqlOptions["priority"], force = false): Promise<FeedPage> {
  const variables = {
    page, perPage: PAGE_SIZE,
    isFollowing: scope === "following" ? true : undefined,
    hasRepliesOrTypeText: scope === "global" && filter === "all" ? true : undefined,
    ...typeFilter(filter),
  };
  const read = (fields: string) => gql<ActivityPage>(
    `query ($page: Int, $perPage: Int, $isFollowing: Boolean, $hasRepliesOrTypeText: Boolean, $type: ActivityType, $type_in: [ActivityType]) {
      Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage }
        activities(isFollowing: $isFollowing, hasRepliesOrTypeText: $hasRepliesOrTypeText, type: $type, type_in: $type_in, sort: [ID_DESC]) { ${fields} }
      }
    }`,
    variables,
    { signal, priority, cacheMs: force ? 0 : undefined, cacheTags: ["activity"] },
  );
  let data: ActivityPage;
  try {
    data = await read(ACTIVITY);
  } catch (cause) {
    // The client already retried once; the lighter shape (no author notes) usually gets through.
    if (scope !== "following" || !isTransientServerError(cause)) throw cause;
    data = await read(ACTIVITY_LITE);
  }
  return toPage(data, page, scope === "following" ? viewerId : null);
}

/** One member's own activity (their posts and list updates), newest first. */
export async function fetchUserFeed(userId: string, filter: FeedFilter = "all", page = 1, signal?: AbortSignal, force = false): Promise<FeedPage> {
  const data = await gql<ActivityPage>(
    `query ($userId: Int, $page: Int, $perPage: Int, $type: ActivityType, $type_in: [ActivityType]) {
      Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage }
        activities(userId: $userId, type: $type, type_in: $type_in, sort: [ID_DESC]) { ${ACTIVITY} }
      }
    }`,
    { userId: Number(userId), page, perPage: PAGE_SIZE, ...typeFilter(filter) },
    { signal, cacheMs: force ? 0 : undefined, cacheTags: ["activity"] },
  );
  return toPage(data, page);
}

/** Posts on a member's profile from other people (AniList messages), newest first. */
export async function fetchProfileMessages(userId: string, page = 1, signal?: AbortSignal): Promise<FeedPage> {
  const data = await gql<ActivityPage>(
    `query ($userId: Int, $page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage }
        activities(userId: $userId, type: MESSAGE, sort: [ID_DESC]) { ${ACTIVITY} }
      }
    }`,
    { userId: Number(userId), page, perPage: PAGE_SIZE },
    { signal, cacheTags: ["activity"] },
  );
  return toPage(data, page);
}

/** Recent list activity for one title from the people you follow ("friends watching"). */
export async function fetchFollowingMediaActivity(mediaId: number, signal?: AbortSignal): Promise<ListPost[]> {
  const data = await gql<ActivityPage>(
    `query ($mediaId: Int) { Page(perPage: 25) { pageInfo { hasNextPage }
      activities(mediaId: $mediaId, isFollowing: true, sort: [ID_DESC]) { ${ACTIVITY} }
    } }`,
    { mediaId },
    { signal, cacheTags: ["activity"] },
  );
  return toPage(data, 1).posts.filter((post): post is ListPost => post.kind === "list");
}

/** One activity with its first replies; null when it was deleted or is private. */
export async function fetchPost(id: string, signal?: AbortSignal): Promise<FeedPost | null> {
  try {
    const data = await gql<{ Activity: ActivityRow }>(`query ($id: Int) { Activity(id: $id) { ${ACTIVITY} } }`, { id: Number(id) }, { signal, cacheTags: ["activity"] });
    return mapActivity(data.Activity);
  } catch (cause) {
    if (cause instanceof Error && /not found/i.test(cause.message)) return null;
    throw cause;
  }
}

export type ReplyPage = { replies: FeedReply[]; hasMore: boolean; page: number };

/** Replies, oldest first (the order AniList shows them in). */
export async function fetchReplies(activityId: string, page = 1, signal?: AbortSignal): Promise<ReplyPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; activityReplies: ReplyRow[] } }>(
    `query ($activityId: Int, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } activityReplies(activityId: $activityId) { ${REPLY} } } }`,
    { activityId: Number(activityId), page },
    { signal, cacheTags: ["activity"] },
  );
  return { replies: data.Page.activityReplies.flatMap((row) => mapReply(row) ?? []), hasMore: data.Page.pageInfo.hasNextPage, page };
}

/** AniList limits posts; very long ones are refused, so the composer stops well before. */
export const POST_MAX_LENGTH = 2000;

function checkText(text: string): string {
  const value = text.trim();
  if (!value) throw new Error("Write something first.");
  if (value.length > POST_MAX_LENGTH) throw new Error(`Posts can be up to ${POST_MAX_LENGTH.toLocaleString()} characters.`);
  return value;
}

/** Posts (or, with an id, edits) a status post. */
export async function saveTextPost(text: string, id?: string): Promise<TextPost> {
  const data = await mutate<{ SaveTextActivity: ActivityRow }>(
    `mutation ($id: Int, $text: String) { SaveTextActivity(id: $id, text: $text) { ${TEXT_ACTIVITY_FIELDS} } }`,
    { id: id ? Number(id) : undefined, text: checkText(text) },
    { invalidate: ["activity"] },
  );
  const post = mapActivity(data.SaveTextActivity);
  if (!post || post.kind !== "text") throw new Error("AniList did not return the post.");
  return post;
}

/** Posts on a member's profile. Private ones are seen only by the two of you. */
export async function sendMessage(recipientId: string, text: string, isPrivate: boolean, id?: string): Promise<MessagePost> {
  const data = await mutate<{ SaveMessageActivity: ActivityRow }>(
    `mutation ($id: Int, $recipientId: Int, $message: String, $private: Boolean) { SaveMessageActivity(id: $id, recipientId: $recipientId, message: $message, private: $private) { ${MESSAGE_ACTIVITY_FIELDS} } }`,
    { id: id ? Number(id) : undefined, recipientId: Number(recipientId), message: checkText(text), private: isPrivate },
    { invalidate: ["activity"] },
  );
  const post = mapActivity(data.SaveMessageActivity);
  if (!post || post.kind !== "message") throw new Error("AniList did not return the message.");
  return post;
}

export async function deletePost(id: string): Promise<void> {
  const result = await mutate<{ DeleteActivity: { deleted: boolean } | null }>(`mutation ($id: Int) { DeleteActivity(id: $id) { deleted } }`, { id: Number(id) }, { invalidate: ["activity"] });
  if (!result.DeleteActivity?.deleted) throw new Error("AniList did not confirm deletion.");
}

export async function saveReply(activityId: string, text: string, id?: string): Promise<FeedReply> {
  const data = await mutate<{ SaveActivityReply: ReplyRow }>(
    `mutation ($id: Int, $activityId: Int, $text: String) { SaveActivityReply(id: $id, activityId: $activityId, text: $text) { ${REPLY} } }`,
    { id: id ? Number(id) : undefined, activityId: Number(activityId), text: checkText(text) },
    { invalidate: ["activity"] },
  );
  const reply = mapReply(data.SaveActivityReply);
  if (!reply) throw new Error("AniList did not return the reply.");
  return reply;
}

export async function deleteReply(id: string): Promise<void> {
  const result = await mutate<{ DeleteActivityReply: { deleted: boolean } | null }>(`mutation ($id: Int) { DeleteActivityReply(id: $id) { deleted } }`, { id: Number(id) }, { invalidate: ["activity"] });
  if (!result.DeleteActivityReply?.deleted) throw new Error("AniList did not confirm deletion.");
}

/** Likes or unlikes a post or reply; returns AniList's count and state after the change. */
export async function toggleLike(id: string, type: LikeTarget): Promise<{ likeCount: number; liked: boolean }> {
  const data = await mutate<{ ToggleLikeV2: { likeCount?: number; isLiked?: boolean } | null }>(
    `mutation ($id: Int, $type: LikeableType) { ToggleLikeV2(id: $id, type: $type) {
      ... on TextActivity { likeCount isLiked } ... on ListActivity { likeCount isLiked } ... on MessageActivity { likeCount isLiked } ... on ActivityReply { likeCount isLiked } ... on Thread { likeCount isLiked } ... on ThreadComment { likeCount isLiked }
    } }`,
    { id: Number(id), type },
    { invalidate: ["activity"] },
  );
  return { likeCount: data.ToggleLikeV2?.likeCount ?? 0, liked: Boolean(data.ToggleLikeV2?.isLiked) };
}

export type UserPage = { users: FeedUser[]; hasMore: boolean; page: number };

export async function fetchLikes(id: string, type: LikeTarget, page = 1, signal?: AbortSignal): Promise<UserPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; likes: UserRow[] } }>(
    `query ($id: Int, $type: LikeableType, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } likes(likeableId: $id, type: $type) { ${USER} } } }`,
    { id: Number(id), type, page },
    { signal, cacheTags: ["activity"] },
  );
  return { users: data.Page.likes.flatMap((row) => row ? [mapUser(row)] : []), hasMore: data.Page.pageInfo.hasNextPage, page };
}

// --- follows ------------------------------------------------------------------------------------------------------

const followingIdsCache = typeof createKeyedCache === "function"
  ? createKeyedCache<number[]>({ name: "following-ids", version: 1, ttlMs: 30 * 60_000, maxEntries: 4, persist: true })
  : null;

/** Clears cached following ID lists in memory on sign-out. */
export function forgetFollowingIds() {
  followingIdsCache?.forget?.();
}

if (typeof onAniListForget === "function") onAniListForget(forgetFollowingIds);

/** Follows or unfollows a member. AniList only offers a toggle, so the current state is read first. */
export async function setFollowing(userId: string, follow: boolean): Promise<boolean> {
  const current = await gql<{ User: { isFollowing?: boolean | null } | null }>(`query ($id: Int) { User(id: $id) { isFollowing } }`, { id: Number(userId) }, { auth: true, cacheTags: ["profile"] });
  if (Boolean(current.User?.isFollowing) === follow) return follow;
  const data = await mutate<{ ToggleFollow: { isFollowing?: boolean | null } | null }>(`mutation ($userId: Int) { ToggleFollow(userId: $userId) { isFollowing } }`, { userId: Number(userId) }, { invalidate: ["profile", "activity"] });
  const following = Boolean(data.ToggleFollow?.isFollowing);
  const targetId = Number(userId);
  if (Number.isInteger(targetId) && targetId > 0) {
    for (const key of followingIdsCache?.keys?.() ?? []) {
      followingIdsCache?.patch?.(key, (ids) => following
        ? (ids.includes(targetId) ? ids : [...ids, targetId])
        : ids.filter((id) => id !== targetId));
    }
  }
  followingIdsCache?.invalidateAll?.();
  return following;
}

/** Answers a follow request (AniList members with a private profile approve followers). */
export async function respondToFollowRequest(userId: string, accept: boolean): Promise<void> {
  if (accept) await mutate(`mutation ($userId: Int) { ApproveFollowRequest(userId: $userId) { id } }`, { userId: Number(userId) }, { invalidate: ["profile", "activity"] });
  else await mutate(`mutation ($userId: Int) { DeclineFollowRequest(userId: $userId) { id } }`, { userId: Number(userId) }, { invalidate: ["profile", "activity"] });
}

async function people(field: "followers" | "following", userId: string, page: number, signal?: AbortSignal, priority?: GqlOptions["priority"]): Promise<UserPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean } } & Record<string, UserRow[]> }>(
    `query ($userId: Int!, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } ${field}(userId: $userId, sort: [USERNAME]) { ${USER} } } }`,
    { userId: Number(userId), page },
    { signal, priority, cacheTags: ["profile"] },
  );
  return { users: (data.Page[field] ?? []).flatMap((row) => row ? [mapUser(row)] : []), hasMore: data.Page.pageInfo.hasNextPage, page };
}

export const fetchFollowers = (userId: string, page = 1, signal?: AbortSignal) => people("followers", userId, page, signal);
export const fetchFollowing = (userId: string, page = 1, signal?: AbortSignal, priority?: GqlOptions["priority"]) => people("following", userId, page, signal, priority);

async function loadFollowingIds(userId: string, signal?: AbortSignal, priority?: GqlOptions["priority"]): Promise<number[]> {
  const ids: number[] = [];
  for (let page = 1; page <= 20; page++) {
    const result = await fetchFollowing(userId, page, signal, priority);
    for (const user of result.users) {
      const id = Number(user.id);
      if (Number.isInteger(id) && id > 0) ids.push(id);
    }
    if (!result.hasMore) break;
  }
  return ids;
}

/** Every id the member follows (up to 1,000), for marking people and filtering feeds. */
export async function fetchFollowingIds(userId: string, signal?: AbortSignal, priority?: GqlOptions["priority"]): Promise<string[]> {
  const ids = followingIdsCache?.get
    ? await followingIdsCache.get(userId, () => loadFollowingIds(userId, undefined, priority), signal)
    : await loadFollowingIds(userId, signal, priority);
  return ids.map(String);
}

/** Members by name, for Search and Find People. */
export async function searchUsers(search: string, page = 1, signal?: AbortSignal): Promise<UserPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; users: UserRow[] } }>(
    `query ($search: String, $page: Int) { Page(page: $page, perPage: 25) { pageInfo { hasNextPage } users(search: $search, sort: [SEARCH_MATCH]) { ${USER} } } }`,
    { search: search.trim(), page },
    { signal, auth: false, cacheTags: [] },
  );
  return { users: data.Page.users.flatMap((row) => row ? [mapUser(row)] : []), hasMore: data.Page.pageInfo.hasNextPage, page };
}
