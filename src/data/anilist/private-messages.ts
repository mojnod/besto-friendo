import { gql } from "./client";
import { deletePost, deleteReply, mapActivity, mapReply, mapUser, MESSAGE_ACTIVITY_FIELDS, REPLY, saveReply, sendMessage,
  type ActivityRow, type FeedReply, type FeedUser, type MessagePost, type ReplyRow } from "./activity";
import { currentUserId, onSessionChange } from "../session";
import { isBlocked } from "../blocks";

type RawMessage = Omit<NonNullable<ActivityRow>, "replies"> & { isLocked?: boolean; replies?: ReplyRow[] };
type Page = { activities: (RawMessage | null)[]; pageInfo: { hasNextPage: boolean } };
type Result = {
  Viewer: { id: number };
  peer?: Parameters<typeof mapUser>[0];
  received: Page; sent: Page;
  recent?: { notifications: ({ activity?: RawMessage | null } | null)[] };
  anchor?: RawMessage | null;
};
export type PrivateThread = { root: MessagePost; peer: FeedUser; replies: FeedReply[]; locked: boolean };
export type MailPage = { threads: PrivateThread[]; peer?: FeedUser; page: number; more: boolean; partial?: boolean };

// AniList does not notify you about your own replies. Remember just the most
// recent parent id, so a reply to an older message is visible on return.
let lastReply: { viewer: string; peer: string; id: string } | undefined;
onSessionChange(() => { lastReply = undefined; });

const fields = `... on MessageActivity { ${MESSAGE_ACTIVITY_FIELDS} isLocked replies { ${REPLY} } }`;
const valid = (id: string) => /^[1-9]\d*$/.test(id) && Number(id) <= 2147483647;
function checkSession(viewer: string, peer?: string) {
  if (!valid(viewer) || viewer !== currentUserId() || (peer !== undefined && (!valid(peer) || peer === viewer || isBlocked(peer)))) {
    throw new Error("Conversation unavailable");
  }
}

function participant(root: MessagePost, viewer: string) {
  if (!root.private || root.user.id === root.recipient.id) return;
  const peer = root.user.id === viewer ? root.recipient : root.recipient.id === viewer ? root.user : undefined;
  return peer && valid(peer.id) && !isBlocked(peer.id) ? peer : undefined;
}

function threadOf(row: RawMessage | null | undefined, viewer: string, target?: string): PrivateThread | null {
  if (!row?.isPrivate || row.type !== "MESSAGE" || !Number.isFinite(new Date(row.createdAt * 1000).getTime())) return null;
  const root = mapActivity({ ...row, replies: undefined });
  if (root?.kind !== "message") return null;
  const peer = participant(root, viewer);
  if (!peer || (target && peer.id !== target)) return null;
  const replies = (row.replies ?? []).flatMap(raw => {
    if (!raw || !Number.isFinite(new Date(raw.createdAt * 1000).getTime())) return [];
    const reply = mapReply(raw);
    return reply && reply.activityId === root.id && (reply.user.id === viewer || reply.user.id === peer.id) ? [reply] : [];
  });
  return { root, peer, replies, locked: !!row.isLocked };
}

// AniList orders activities by creation. Include recent reply notifications to surface
// older threads without resetting the member's global unread counter.
export async function fetchMail(viewer: string, target?: string, page = 1, signal?: AbortSignal, anchor?: string): Promise<MailPage> {
  checkSession(viewer, target);
  const recentParent = lastReply?.viewer === viewer && (!target || target === lastReply.peer) ? lastReply.id : undefined;
  const focus = (target && anchor) || recentParent;
  const pinned = page === 1 && focus && valid(focus) ? Number(focus) : undefined;
  const recent = page === 1;
  // AniList can time out when both participant filters are set on one activity list.
  // Use the same two indexed reads as the inbox. threadOf checks both IDs locally.
  const received = `received: Page(page: $page, perPage: 25) { pageInfo { hasNextPage }
      activities(type: MESSAGE, userId: $me, sort: [ID_DESC]) { ${fields} } }`;
  const sent = `sent: Page(page: $page, perPage: 25) { pageInfo { hasNextPage }
      activities(type: MESSAGE, messengerId: $me, sort: [ID_DESC]) { ${fields} } }`;
  const options = { auth: true, cacheMs: 0, keep: false, signal };
  const request = (direction?: "received" | "sent") => gql<Result>(`query PrivateMail($me: Int!, $page: Int!${target ? ", $peer: Int!" : ""}${!direction && pinned ? ", $anchor: Int!" : ""}) {
    Viewer { id }
    ${target ? "peer: User(id: $peer) { id name avatar { large medium } }" : ""}
    ${direction === "sent" ? "" : received}
    ${direction === "received" ? "" : sent}
    ${!direction && pinned ? `anchor: Activity(id: $anchor) { ${fields} }` : ""}
    ${!direction && recent ? `recent: Page(page: 1, perPage: 20) {
      notifications(type_in: [ACTIVITY_REPLY, ACTIVITY_REPLY_SUBSCRIBED], resetNotificationCount: false) {
        ... on ActivityReplyNotification { activity { ${fields} } }
        ... on ActivityReplySubscribedNotification { activity { ${fields} } }
      }
    }` : ""}
  }`, { me: Number(viewer), page, ...(target && { peer: Number(target) }), ...(!direction && pinned && { anchor: pinned }) }, options);
  // Optional notification parents or a large reply tree can fail the combined query.
  // Recover only missing directions. Never combine results across sessions.
  const read = async (direction?: "received" | "sent") => {
    checkSession(viewer, target);
    try {
      return await request(direction);
    } catch (error) {
      const status = (error as { status?: number })?.status;

      if (signal?.aborted || !status || [401, 408, 429].includes(status)) throw error;
      return undefined;
    }
  };
  const primary = await read();

  const usable = (value?: Page) => Array.isArray(value?.activities);
  const incoming = usable(primary?.received) ? primary : await read("received");
  const outgoing = usable(primary?.sent) ? primary : await read("sent");
  checkSession(viewer, target);
  for (const result of [primary, incoming, outgoing]) {
    if (result && (String(result.Viewer?.id) !== viewer || (target && String(result.peer?.id) !== target))) throw new Error("Conversation unavailable");
  }
  if (!usable(incoming?.received) && !usable(outgoing?.sent)) {
    if (!target || page !== 1) throw new Error("Messages unavailable");
    // A verified recipient can still receive a new private message when history is down.
    const identity = primary ?? incoming ?? outgoing ?? await gql<Pick<Result, "Viewer" | "peer">>(`query PrivateRecipient($peer: Int!) {
      Viewer { id }
      peer: User(id: $peer) { id name avatar { large medium } }
    }`, { peer: Number(target) }, options);
    checkSession(viewer, target);
    if (String(identity.Viewer?.id) !== viewer || !identity.peer || String(identity.peer.id) !== target) throw new Error("Conversation unavailable");
    return { threads: [], page, peer: mapUser(identity.peer), partial: true, more: false };
  }
  const empty: Page = { activities: [], pageInfo: { hasNextPage: false } };
  const data = { ...(primary ?? incoming ?? outgoing), received: incoming?.received ?? empty, sent: outgoing?.sent ?? empty };
  const rows = [...(data.received.activities ?? []), ...(data.sent.activities ?? []), data.anchor, ...(data.recent?.notifications ?? []).map(n => n?.activity)];
  const threads = new Map<string, PrivateThread>();
  for (const row of rows) {
    const thread = threadOf(row, viewer, target);
    if (thread) threads.set(thread.root.id, thread);
  }
  return { threads: [...threads.values()], page, peer: data.peer ? mapUser(data.peer) : undefined,
    partial: !usable(incoming?.received) || !usable(outgoing?.sent),
    more: !!(data.received.pageInfo?.hasNextPage || data.sent.pageInfo?.hasNextPage) };
}

export type MailItem = { thread: PrivateThread; entry: MessagePost | FeedReply; key: string };
export function mailItems(threads: PrivateThread[], inbox: boolean): MailItem[] {
  const items = new Map<string, MailItem>();
  for (const thread of threads) {
    if (isBlocked(thread.peer.id)) continue;
    for (const entry of [thread.root, ...thread.replies]) {
      const key = inbox ? thread.peer.id : ("activityId" in entry ? "reply:" : "message:") + entry.id;
      const prior = items.get(key)?.entry;
      if (prior && (prior.createdAt > entry.createdAt || (prior.createdAt === entry.createdAt && Number(prior.id) > Number(entry.id)))) continue;
      items.set(key, { entry, key, thread });
    }
  }
  return [...items.values()].sort((a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt) || Number(b.entry.id) - Number(a.entry.id));
}

export async function deletePrivate(viewer: string, peer: string, { thread, entry }: MailItem) {
  checkSession(viewer, peer);
  const root = thread.root;
  if (!valid(entry.id) || entry.user.id !== viewer || participant(root, viewer)?.id !== peer) throw new Error("Conversation unavailable");
  if ("activityId" in entry) {
    if (entry.activityId !== root.id || !thread.replies.some(reply => reply.id === entry.id && reply.user.id === viewer)) throw new Error("Conversation unavailable");
    await deleteReply(entry.id);
  } else {
    if (entry.id !== root.id || root.user.id !== viewer) throw new Error("Conversation unavailable");
    await deletePost(entry.id);
    if (lastReply?.viewer === viewer && lastReply.id === root.id) lastReply = undefined;
  }
}

export async function sendPrivate(viewer: string, peer: string, text: string, replyTo?: string): Promise<PrivateThread | null> {
  checkSession(viewer, peer);
  if (replyTo !== undefined) {
    // A reply inherits visibility. Never post to a missing, public or re-addressed activity.
    if (!valid(replyTo)) throw new Error("Conversation unavailable");
    const result = await gql<{ Activity: RawMessage | null }>(`query PrivateParent($id: Int!) {
      Activity(id: $id) { ${fields} }
    }`, { id: Number(replyTo) }, { auth: true, cacheMs: 0, keep: false });
    checkSession(viewer, peer);
    const parent = threadOf(result.Activity, viewer, peer);
    if (!parent || parent.locked || parent.root.id !== replyTo) throw new Error("Conversation unavailable");
    const saved = await saveReply(replyTo, text);
    checkSession(viewer, peer);
    if (saved.activityId !== replyTo || saved.user.id !== viewer) return null;
    lastReply = { viewer, peer, id: replyTo };
    return { ...parent, replies: [...parent.replies.filter(r => r.id !== saved.id), saved] };
  }
  const root = await sendMessage(peer, text, true);
  checkSession(viewer, peer);
  const person = participant(root, viewer);
  return person?.id === peer && root.user.id === viewer ? { root, peer: person, replies: [], locked: false } : null;
}
