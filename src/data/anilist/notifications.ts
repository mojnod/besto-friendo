import { type Anime } from "../anime";
import { gql } from "./client";
import { MEDIA_CARD, type MediaRow } from "./media";
import { rememberMedia } from "./media-cache";
import { mapUser, type FeedUser } from "./activity";

/**
 * AniList's notifications for the signed-in member: follows, likes, replies, mentions, profile messages, episodes
 * airing for shows on their list, and title changes. Reading a page with `reset` clears AniList's unread count.
 * Forum (thread) notifications link out to AniList, since Besto Friendo has no forum.
 */
export type NotificationRoute =
  | { kind: "post"; id: string }
  | { kind: "profile"; id: string }
  | { kind: "title"; id: number }
  | { kind: "web"; url: string };

export type AppNotification = {
  id: string;
  type: string;
  createdAt: string;
  /** Who did it, when a person did. */
  user: FeedUser | null;
  /** The title it is about, when there is one (airing, related additions, data changes). */
  media: Anime | null;
  /** The sentence after the name: "liked your post", "Episode 5 of Frieren aired". */
  text: string;
  episode?: number | null;
  deletedMediaTitle?: string | null;
  reason?: string | null;
  route: NotificationRoute | null;
  /** A follow request waiting for an answer. */
  request?: boolean;
};

const USER = `id name avatar { large medium }`;
const MEDIA = `media { ${MEDIA_CARD} }`;
const SOCIAL = `
  ... on FollowingNotification { id type context createdAt user { ${USER} } }
  ... on FollowRequestNotification { id type context pending createdAt user { ${USER} } }
  ... on FollowRequestAcceptedNotification { id type context createdAt user { ${USER} } }
  ... on ActivityMessageNotification { id type activityId context createdAt user { ${USER} } }
  ... on ActivityMentionNotification { id type activityId context createdAt user { ${USER} } }
  ... on ActivityReplyNotification { id type activityId context createdAt user { ${USER} } }
  ... on ActivityReplySubscribedNotification { id type activityId context createdAt user { ${USER} } }
  ... on ActivityLikeNotification { id type activityId context createdAt user { ${USER} } }
  ... on ActivityReplyLikeNotification { id type activityId context createdAt user { ${USER} } }
  ... on ThreadCommentMentionNotification { id type context createdAt user { ${USER} } thread { siteUrl } }
  ... on ThreadCommentReplyNotification { id type context createdAt user { ${USER} } thread { siteUrl } }
  ... on ThreadCommentSubscribedNotification { id type context createdAt user { ${USER} } thread { siteUrl } }
  ... on ThreadCommentLikeNotification { id type context createdAt user { ${USER} } thread { siteUrl } }
  ... on ThreadLikeNotification { id type context createdAt user { ${USER} } thread { siteUrl } }
`;
const NOTIFICATION = `
  ${SOCIAL}
  ... on AiringNotification { id type episode contexts createdAt ${MEDIA} }
  ... on RelatedMediaAdditionNotification { id type context createdAt ${MEDIA} }
  ... on MediaDataChangeNotification { id type context reason createdAt ${MEDIA} }
  ... on MediaMergeNotification { id type context reason createdAt ${MEDIA} }
  ... on MediaDeletionNotification { id type context reason deletedMediaTitle createdAt }
`;

type Row = {
  id: number; type: string; createdAt?: number | null; context?: string | null; contexts?: (string | null)[] | null; reason?: string | null;
  episode?: number | null; activityId?: number | null; deletedMediaTitle?: string | null; pending?: boolean | null;
  user?: Parameters<typeof mapUser>[0]; media?: MediaRow | null; thread?: { siteUrl?: string | null } | null;
} | null;

/** AniList's context strings start with a space (" liked your activity."); trimmed and without the full stop. */
const clean = (value: string | null | undefined) => (value ?? "").trim().replace(/\.$/, "");

const ACTIVITY_WORDS: Record<string, string> = {
  ACTIVITY_MESSAGE: "posted on your profile",
  ACTIVITY_MENTION: "mentioned you in a post",
  ACTIVITY_REPLY: "replied to your post",
  ACTIVITY_REPLY_SUBSCRIBED: "replied to a post you follow",
  ACTIVITY_LIKE: "liked your post",
  ACTIVITY_REPLY_LIKE: "liked your reply",
};

const forumWords: Record<string, string> = {
  THREAD_COMMENT_MENTION: "mentioned you in the forum", THREAD_COMMENT_REPLY: "replied in the forum",
  THREAD_COMMENT_SUBSCRIBED: "replied to a thread you follow", THREAD_COMMENT_LIKE: "liked your forum reply", THREAD_LIKE: "liked your forum post",
};

export function notificationText(item: AppNotification, t: (key: string) => string) {
  const title = item.media?.title ?? item.deletedMediaTitle ?? t("A title on your list");
  switch (item.type) {
    case "AIRING": return t("Episode {n} of {title} aired").replace("{n}", String(item.episode ?? "?")).replace("{title}", () => title);
    case "RELATED_MEDIA_ADDITION": return t("{title} was added to AniList").replace("{title}", () => title);
    case "MEDIA_MERGE":
    case "MEDIA_DATA_CHANGE": return t("{title} was updated").replace("{title}", () => title) + (item.reason ? ": " + item.reason : "");
    case "MEDIA_DELETION": return t("{title} was removed from AniList").replace("{title}", () => title);
    default: return t(forumWords[item.type] ?? item.text);
  }
}

export function mapNotification(row: Row): AppNotification | null {
  if (!row?.id) return null;
  const [media] = row.media ? rememberMedia([row.media]) : [null];
  const user = row.user ? mapUser(row.user) : null;
  const base = { id: String(row.id), type: row.type, createdAt: new Date((row.createdAt ?? 0) * 1000).toISOString(), user, media: media ?? null };
  switch (row.type) {
    case "AIRING":
      return media ? { ...base, episode: row.episode, text: `Episode ${row.episode ?? "?"} of ${media.title} aired`, route: { kind: "title", id: media.id } } : null;
    case "FOLLOWING":
      return { ...base, text: "started following you", route: user ? { kind: "profile", id: user.id } : null };
    case "FOLLOW_REQUEST":
      return { ...base, text: "asked to follow you", route: user ? { kind: "profile", id: user.id } : null, request: Boolean(row.pending) };
    case "FOLLOW_REQUEST_ACCEPTED":
      return { ...base, text: "accepted your follow request", route: user ? { kind: "profile", id: user.id } : null };
    case "RELATED_MEDIA_ADDITION":
      return media ? { ...base, text: `${media.title} was added to AniList`, route: { kind: "title", id: media.id } } : null;
    case "MEDIA_DATA_CHANGE":
    case "MEDIA_MERGE":
      return media ? { ...base, reason: row.reason ? clean(row.reason) : null, text: `${media.title} was updated${row.reason ? `: ${clean(row.reason)}` : ""}`, route: { kind: "title", id: media.id } } : null;
    case "MEDIA_DELETION":
      return { ...base, deletedMediaTitle: row.deletedMediaTitle, text: `${row.deletedMediaTitle ?? "A title on your list"} was removed from AniList`, route: null };
    default:
      if (ACTIVITY_WORDS[row.type] && row.activityId) return { ...base, text: ACTIVITY_WORDS[row.type], route: { kind: "post", id: String(row.activityId) } };
      if (row.type.startsWith("THREAD")) return { ...base, text: clean(row.context) || "replied in the forum", route: row.thread?.siteUrl ? { kind: "web", url: row.thread.siteUrl } : null };
      return null;
  }
}

export type NotificationPage = { items: AppNotification[]; hasMore: boolean; page: number };

/** A page of notifications, newest first. `reset` marks them read on AniList. */
export async function fetchNotifications(page = 1, reset = false, signal?: AbortSignal): Promise<NotificationPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; notifications: Row[] } }>(
    `query ($page: Int, $reset: Boolean) { Page(page: $page, perPage: 30) { pageInfo { hasNextPage } notifications(resetNotificationCount: $reset) { ${NOTIFICATION} } } }`,
    { page, reset },
    { signal, auth: true },
  );
  return { items: data.Page.notifications.flatMap((row) => mapNotification(row) ?? []), hasMore: data.Page.pageInfo.hasNextPage, page };
}

/** Read the unread prefix before filtering out non-social rows. Never reset the inbox. */
export async function unreadSocialNotifications(): Promise<AppNotification[]> {
  const data = await gql<{ Viewer: { unreadNotificationCount: number }; Page: { notifications: Row[] } }>(
    `query {
      Viewer { unreadNotificationCount }
      Page(page: 1, perPage: 50) { notifications(resetNotificationCount: false) { ${SOCIAL} } }
    }`, {}, { auth: true, priority: "background", cacheMs: 0, keep: false },
  );
  return data.Page.notifications.slice(0, data.Viewer.unreadNotificationCount).flatMap((row) => mapNotification(row) ?? []);
}

/** How many unread notifications AniList holds for the member. */
export async function countUnreadNotifications(signal?: AbortSignal): Promise<number> {
  const data = await gql<{ Viewer: { unreadNotificationCount?: number | null } | null }>(`query { Viewer { unreadNotificationCount } }`, {}, { signal, auth: true });
  return data.Viewer?.unreadNotificationCount ?? 0;
}
