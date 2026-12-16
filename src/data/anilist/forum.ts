import type { MediaKind } from "../anime";
import { gql, mutate } from "./client";
import { mapUser, POST_MAX_LENGTH, type FeedPage, type FeedUser, type ThreadPost } from "./activity";

/**
 * AniList's forum episode threads. For airing shows, members (or AniList's regulars) open one thread per episode in
 * the Release Discussion category, titled "[Spoilers] <Show> - Episode 10 Discussion" and linked to the show. The
 * episode chat shows that thread when there is one; comments and replies are AniList's own.
 */

const RELEASE_DISCUSSION = 5;
/** One request lists a show's newest episode threads; it is reused for ten minutes. */
const THREADS_CACHE_MS = 10 * 60_000;
const COMMENTS_CACHE_MS = 2 * 60_000;
const USER = `id name avatar { large medium }`;

export type EpisodeThread = { id: string; title: string; body: string; user: FeedUser; replyCount: number; createdAt: string; siteUrl: string | null };

export type ForumComment = {
  id: string;
  user: FeedUser;
  text: string;
  createdAt: string;
  likeCount: number;
  liked: boolean;
  replies: ForumComment[];
};

/** The episode an episode-discussion title is for: "… - Episode 10 Discussion" → 10. */
export function threadEpisode(title: string, kind: MediaKind = "anime"): number | null {
  const pattern = kind === "manga"
    ? /\bch(?:apters?|ap)?\.?\s*#?\s*(\d{1,4})\b(?!\s*[-–—~.,&/]\s*\d)/i
    : /\bepisodes?\s*#?\s*(\d{1,4})\b(?!\s*[-–~]\s*\d)/i;
  const match = pattern.exec(title);
  return match && /discussion/i.test(title) ? Number(match[1]) : null;
}

type ThreadRow = { id: number; title?: string | null; body?: string | null; replyCount?: number | null; createdAt: number; siteUrl?: string | null; user?: Parameters<typeof mapUser>[0] } | null;

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const mapThread = (row: NonNullable<ThreadRow>): EpisodeThread => ({
  id: String(row.id), title: (row.title ?? "").trim(), body: row.body ?? "", user: mapUser(row.user ?? null),
  replyCount: row.replyCount ?? 0, createdAt: iso(row.createdAt), siteUrl: row.siteUrl ?? null,
});

const THREAD_FIELDS = `id title body replyCount createdAt siteUrl user { ${USER} }`;

/**
 * The show's forum thread for this episode, or null when nobody opened one. The show's newest 50 Release
 * Discussion threads come in one request and serve every episode of a season; a long runner's older episodes are
 * looked up by title.
 */
export async function findEpisodeThread(mediaId: number, episode: number, signal?: AbortSignal, kind: MediaKind = "anime"): Promise<EpisodeThread | null> {
  const query = `query ($mediaId: Int, $category: Int, $search: String) { Page(perPage: 50) {
    threads(mediaCategoryId: $mediaId, categoryId: $category, search: $search, sort: [ID_DESC]) { ${THREAD_FIELDS} }
  } }`;
  const pick = (rows: ThreadRow[]) => {
    // Several can exist (a duplicate opened by someone else); the one with the most talk wins.
    const matches = rows.filter((row): row is NonNullable<ThreadRow> => Boolean(row?.id) && threadEpisode(row?.title ?? "", kind) === episode);
    matches.sort((a, b) => (b.replyCount ?? 0) - (a.replyCount ?? 0));
    return matches[0] ? mapThread(matches[0]) : null;
  };
  const recent = await gql<{ Page: { threads: ThreadRow[] } }>(query, { mediaId, category: RELEASE_DISCUSSION }, { signal, auth: false, cacheMs: THREADS_CACHE_MS, cacheTags: [] });
  const found = pick(recent.Page.threads);
  if (found || recent.Page.threads.length < 50) return found;
  const searched = await gql<{ Page: { threads: ThreadRow[] } }>(query, { mediaId, category: RELEASE_DISCUSSION, search: kind === "manga" ? String(episode) : `Episode ${episode}` }, { signal, auth: false, cacheMs: THREADS_CACHE_MS, cacheTags: [] });
  return pick(searched.Page.threads);
}

type CommentJson = { id: number; comment?: string | null; createdAt: number; likeCount?: number | null; isLiked?: boolean | null; user?: { id?: number; name?: string; avatar?: { large?: string | null; medium?: string | null } | null } | null; childComments?: CommentJson[] | null };

/** Replies come back as raw JSON, which carries only the member's name: no id or avatar. */
function mapComment(row: CommentJson): ForumComment {
  return {
    id: String(row.id),
    user: { id: row.user?.id ? String(row.user.id) : "", name: row.user?.name ?? "AniList member", avatar: row.user?.avatar?.large ?? row.user?.avatar?.medium ?? null },
    text: row.comment ?? "",
    createdAt: iso(row.createdAt),
    likeCount: row.likeCount ?? 0,
    liked: Boolean(row.isLiked),
    replies: (row.childComments ?? []).map(mapComment),
  };
}

export type ForumCommentPage = { comments: ForumComment[]; hasMore: boolean; page: number };

/** Top-level comments, oldest first, each with its replies. */
export async function fetchThreadComments(threadId: string, page = 1, signal?: AbortSignal): Promise<ForumCommentPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; threadComments: CommentJson[] } }>(
    `query ($threadId: Int, $page: Int) { Page(page: $page, perPage: 25) { pageInfo { hasNextPage }
      threadComments(threadId: $threadId, sort: [ID]) { id comment createdAt likeCount isLiked user { ${USER} } childComments }
    } }`,
    { threadId: Number(threadId), page },
    { signal, cacheMs: COMMENTS_CACHE_MS, cacheTags: ["activity"] },
  );
  return { comments: data.Page.threadComments.filter(Boolean).map(mapComment), hasMore: data.Page.pageInfo.hasNextPage, page };
}

/** Posts a comment on the thread, or a reply under a comment. */
export async function saveThreadComment(threadId: string, text: string, parentId?: string): Promise<ForumComment> {
  const value = text.trim();
  if (!value) throw new Error("Write something first.");
  if (value.length > POST_MAX_LENGTH) throw new Error(`Comments can be up to ${POST_MAX_LENGTH.toLocaleString()} characters.`);
  const data = await mutate<{ SaveThreadComment: CommentJson | null }>(
    `mutation ($threadId: Int, $parentId: Int, $comment: String) { SaveThreadComment(threadId: $threadId, parentCommentId: $parentId, comment: $comment) { id comment createdAt likeCount isLiked user { ${USER} } } }`,
    { threadId: Number(threadId), parentId: parentId ? Number(parentId) : undefined, comment: value },
    { invalidate: ["activity"] },
  );
  if (!data.SaveThreadComment) throw new Error("AniList did not return the comment.");
  return mapComment(data.SaveThreadComment);
}

export async function deleteThreadComment(id: string): Promise<void> {
  await mutate(`mutation ($id: Int) { DeleteThreadComment(id: $id) { deleted } }`, { id: Number(id) }, { invalidate: ["activity"] });
}

// --- The forum in Socials -----------------------------------------------------------------------------------------

/** AniList's forum categories, in the order its forum lists them. */
export const FORUM_CATEGORIES = [
  { id: null, name: "All Categories" },
  { id: 7, name: "General" },
  { id: 1, name: "Anime" },
  { id: 2, name: "Manga" },
  { id: 5, name: "Release Discussion" },
  { id: 13, name: "Site Announcements" },
  { id: 19, name: "Events" },
  { id: 8, name: "News" },
  { id: 9, name: "Music" },
  { id: 10, name: "Gaming" },
  { id: 4, name: "Visual Novels" },
  { id: 3, name: "Light Novels" },
  { id: 16, name: "Forum Games" },
  { id: 15, name: "Recommendations" },
  { id: 11, name: "Site Feedback" },
  { id: 12, name: "Bug Reports" },
  { id: 18, name: "AniList Apps" },
] as const;
export type ForumCategoryId = typeof FORUM_CATEGORIES[number]["id"];

/** Global: every thread, most recently replied first. Following: threads you subscribe to. You: threads you started. */
export type ForumScope = "global" | "subscribed" | "user";

type FeedThreadRow = {
  id: number; title?: string | null; body?: string | null; replyCount?: number | null; viewCount?: number | null; likeCount?: number | null; isLiked?: boolean | null;
  isLocked?: boolean | null; createdAt: number; repliedAt?: number | null; siteUrl?: string | null;
  user?: Parameters<typeof mapUser>[0]; replyUser?: Parameters<typeof mapUser>[0];
  categories?: ({ name: string } | null)[] | null;
  mediaCategories?: ({ id: number; type?: string | null; title?: { userPreferred?: string | null } | null } | null)[] | null;
} | null;

const FEED_THREAD = `id title body(asHtml: false) replyCount viewCount likeCount isLiked isLocked createdAt repliedAt siteUrl
  user { ${USER} } replyUser { ${USER} } categories { name } mediaCategories { id type title { userPreferred } }`;
const FORUM_PAGE_SIZE = 20;
/** A forum page is reused for a minute: the feed's own device copy covers longer gaps. */
const FORUM_CACHE_MS = 60_000;

export function mapThreadPost(row: NonNullable<FeedThreadRow>): ThreadPost {
  const user = mapUser(row.user ?? null);
  const replyUser = row.replyUser && row.replyCount ? mapUser(row.replyUser) : null;
  return {
    kind: "thread", id: String(row.id), key: `thread:${row.id}`, user,
    title: (row.title ?? "").trim() || "Untitled thread", text: row.body ?? "",
    createdAt: iso(row.repliedAt || row.createdAt), startedAt: iso(row.createdAt),
    likeCount: row.likeCount ?? 0, replyCount: row.replyCount ?? 0, liked: Boolean(row.isLiked), viewCount: row.viewCount ?? 0,
    siteUrl: row.siteUrl ?? null, locked: Boolean(row.isLocked), replyUser,
    categories: (row.categories ?? []).flatMap((category) => category?.name ? [category.name] : []),
    media: (row.mediaCategories ?? []).flatMap((media) => media ? [{ id: media.id, kind: media.type === "MANGA" ? "manga" as const : "anime" as const, title: media.title?.userPreferred ?? "Untitled" }] : []),
  };
}

/** One page of forum threads for Socials, as feed posts. */
export async function fetchForumFeed(scope: ForumScope, options: { userId?: string | null; categoryId?: ForumCategoryId; page?: number; signal?: AbortSignal; force?: boolean }): Promise<FeedPage> {
  const page = options.page ?? 1;
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; threads: FeedThreadRow[] } }>(
    `query ($page: Int, $perPage: Int, $categoryId: Int, $userId: Int, $subscribed: Boolean, $sort: [ThreadSort]) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage }
      threads(categoryId: $categoryId, userId: $userId, subscribed: $subscribed, sort: $sort) { ${FEED_THREAD} }
    } }`,
    {
      page, perPage: FORUM_PAGE_SIZE, categoryId: options.categoryId ?? undefined,
      userId: scope === "user" && options.userId ? Number(options.userId) : undefined,
      subscribed: scope === "subscribed" ? true : undefined,
      // Your own threads read newest first; everything else by its latest reply, as AniList's forum does.
      sort: scope === "user" ? ["ID_DESC"] : ["REPLIED_AT_DESC"],
    },
    { signal: options.signal, auth: scope === "subscribed" ? true : undefined, cacheMs: options.force ? 0 : FORUM_CACHE_MS, cacheTags: ["activity"] },
  );
  return { posts: data.Page.threads.flatMap((row) => row?.id ? [mapThreadPost(row)] : []), hasMore: data.Page.pageInfo.hasNextPage, page };
}

const heldThreads = new Map<string, ThreadPost>();
/** Keeps a thread opened from the feed, so its page draws at once instead of waiting for AniList. */
export function rememberThread(post: ThreadPost) { heldThreads.set(post.id, post); if (heldThreads.size > 50) heldThreads.delete(heldThreads.keys().next().value as string); }
export const peekThread = (id: string) => heldThreads.get(id) ?? null;

/** One thread by id, for its own page. Null when AniList has no such thread. */
export async function fetchThread(id: string, signal?: AbortSignal): Promise<ThreadPost | null> {
  const data = await gql<{ Thread: FeedThreadRow }>(`query ($id: Int) { Thread(id: $id) { ${FEED_THREAD} } }`, { id: Number(id) }, { signal, cacheMs: FORUM_CACHE_MS, cacheTags: ["activity"] });
  return data.Thread?.id ? mapThreadPost(data.Thread) : null;
}

/** The fields the forum view needs, from a thread in the feed. */
export const threadOf = (post: ThreadPost): EpisodeThread => ({ id: post.id, title: post.title, body: post.text, user: post.user, replyCount: post.replyCount, createdAt: post.startedAt, siteUrl: post.siteUrl });

/** A member you follow who has this title on their list, as AniList's title page lists them. */
export type FollowingEntry = {
  user: FeedUser;
  status: "CURRENT" | "PLANNING" | "COMPLETED" | "DROPPED" | "PAUSED" | "REPEATING";
  progress: number;
  /** On the app's 1-10 scale; null when they have not rated it. */
  score: number | null;
};
export type TitleCommunity = { following: FollowingEntry[]; threads: ThreadPost[]; moreThreads: boolean };

type FollowingRow = { status?: FollowingEntry["status"] | null; progress?: number | null; score?: number | null; user?: Parameters<typeof mapUser>[0] } | null;
const TITLE_THREADS = 3;
const TITLE_FOLLOWING = 25;
/** A title page's community lists are reused for five minutes: reopening a title asks AniList nothing new. */
const TITLE_COMMUNITY_CACHE_MS = 5 * 60_000;

export function mapFollowingEntries(rows: readonly FollowingRow[]): FollowingEntry[] {
  return rows.flatMap((row) => row?.user?.id && row.status ? [{
    user: mapUser(row.user), status: row.status, progress: row.progress ?? 0,
    score: row.score ? Math.round(row.score) / 10 : null,
  }] : []);
}

/**
 * A title page's Threads (its forum threads, pinned first, then by latest reply) and, signed in, Following (the
 * people you follow who have it on their list, most recently updated first): one request for both.
 */
export async function fetchTitleCommunity(mediaId: number, signedIn: boolean, options: { signal?: AbortSignal; force?: boolean } = {}): Promise<TitleCommunity> {
  const following = signedIn
    ? `following: Page(perPage: ${TITLE_FOLLOWING}) { mediaList(mediaId: $id, isFollowing: true, sort: [UPDATED_TIME_DESC]) { status progress score(format: POINT_100) user { ${USER} } } }`
    : "";
  const data = await gql<{ threads: { pageInfo: { hasNextPage: boolean }; threads: FeedThreadRow[] }; following?: { mediaList: FollowingRow[] } }>(
    `query ($id: Int) {
      threads: Page(perPage: ${TITLE_THREADS}) { pageInfo { hasNextPage } threads(mediaCategoryId: $id, sort: [IS_STICKY, REPLIED_AT_DESC]) { ${FEED_THREAD} } }
      ${following}
    }`,
    { id: mediaId },
    { signal: options.signal, auth: signedIn ? true : false, cacheMs: options.force ? 0 : TITLE_COMMUNITY_CACHE_MS, cacheTags: ["activity"] },
  );
  return {
    threads: data.threads.threads.flatMap((row) => row?.id ? [mapThreadPost(row)] : []),
    moreThreads: data.threads.pageInfo.hasNextPage,
    following: mapFollowingEntries(data.following?.mediaList ?? []),
  };
}
