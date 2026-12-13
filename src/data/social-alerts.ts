import { notificationStrings } from "./languages";
import * as BackgroundTask from "expo-background-task";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { notificationText, unreadSocialNotifications, type AppNotification } from "./anilist/notifications";
import { readHiddenIds } from "./blocks";
import { readLocal, writeLocal } from "./local-store";
import { currentUserId, loadSession, onSessionChange } from "./session";

const TASK = "besto-social-check";
export const SOCIAL_CHANNEL = "besto-social";
const PREFS = "social-alerts";
const SEEN = "social-alert-ids";
export const SOCIAL_LABELS = {
  likes: "Likes", replies: "Replies", mentions: "Mentions", follows: "Follows and requests",
  messages: "Profile messages", threads: "Forum activity",
};
export type Category = keyof typeof SOCIAL_LABELS;
// Each enabled category records its start time. Old unread posts stay in the inbox.
export type SocialPrefs = Partial<Record<Category, number>>;
export const readSocialPrefs = (id: string) => readLocal<SocialPrefs>(PREFS, id, {});

export function changeSocialCategory(prefs: SocialPrefs, key: Category, enabled: boolean) {
  const next = { ...prefs };
  if (enabled) next[key] = Date.now();
  else delete next[key];
  return next;
}

function category(type: string): Category | null {
  if (type.endsWith("_LIKE")) return "likes";
  if (type.endsWith("_MENTION")) return "mentions";
  if (type.startsWith("THREAD_")) return "threads";
  if (type.startsWith("FOLLOW")) return "follows";
  if (type.startsWith("ACTIVITY_REPLY")) return "replies";
  return type === "ACTIVITY_MESSAGE" ? "messages" : null;
}

export function socialGroups(items: AppNotification[], prefs: SocialPrefs, hidden: Set<string>, seen: Set<string>) {
  const groups = new Map<string, AppNotification[]>();
  for (const item of items) {
    const key = category(item.type);
    const since = key && prefs[key];
    if (!since || !(Date.parse(item.createdAt) >= since) || seen.has(item.id) || (item.user && hidden.has(item.user.id))) continue;
    seen.add(item.id);
    const group = key === "likes" && item.route ? item.type + JSON.stringify(item.route) : item.id;
    const rows = groups.get(group) ?? [];
    rows.push(item);
    groups.set(group, rows);
  }
  return [...groups.values()];
}

async function checkSocialAlerts() {
  const id = (await loadSession())?.user.id;
  if (!id || !(await Notifications.getPermissionsAsync()).granted) return;
  const prefs = await readSocialPrefs(id);
  if (!Object.values(prefs).some(Boolean)) return;
  const channel = await Notifications.getNotificationChannelAsync(SOCIAL_CHANNEL);
  if (channel?.importance === Notifications.AndroidImportance.NONE) return;
  const [items, hidden, seen] = await Promise.all([
    unreadSocialNotifications(), readHiddenIds(id), readLocal<string[]>(SEEN, id, []),
  ]);
  const t = await notificationStrings();
  const groups = socialGroups(items, prefs, hidden, new Set(seen));
  // Avoid a burst of sounds after a long offline period.
  const summary = groups.length > 4;
  let delivered = seen;
  for (const rows of summary ? [groups.flat()] : groups) {
    if (prefs !== await readSocialPrefs(id) || currentUserId() !== id) return;
    const first = rows[0];
    const name = first.user?.name ?? t("Someone");
    const body = summary ? t("{n} new notifications on AniList").replace("{n}", String(rows.length))
      : rows.length > 1 ? t(first.type.startsWith("THREAD") ? "{n} new likes on your forum activity" : first.type.includes("REPLY") ? "{n} new likes on your reply" : "{n} new likes on your post").replace("{n}", String(rows.length))
      : `${name} ${notificationText(first, t)}`;
    await Notifications.scheduleNotificationAsync({
      identifier: `${SOCIAL_CHANNEL}-${id}-${first.id}`,
      content: { title: "Besto Friendo", body, data: { kind: SOCIAL_CHANNEL, owner: id, route: summary ? null : first.route } },
      trigger: { channelId: SOCIAL_CHANNEL },
    });
    delivered = [...rows.map((row) => row.id), ...delivered].slice(0, 200);
    await writeLocal(SEEN, id, delivered);
  }
}

if (Platform.OS === "android") {
  TaskManager.defineTask(TASK, async ({ error }) => {
    if (error) return BackgroundTask.BackgroundTaskResult.Failed;
    try {
      await checkSocialAlerts();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
  onSessionChange((event) => {
    if (event === "SIGNED_OUT") void syncSocialTask().catch(() => undefined);
  });
}

let syncing = Promise.resolve();
export function syncSocialTask() {
  const operation = syncing.then(async () => {
    if (Platform.OS !== "android") return;
    const id = currentUserId();
    const enabled = id && Object.values(await readSocialPrefs(id)).some(Boolean);
    if (enabled) {
      await Notifications.setNotificationChannelAsync(SOCIAL_CHANNEL, {
        name: (await notificationStrings())("Social activity"), importance: Notifications.AndroidImportance.DEFAULT,
      });
      await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 });
      if (!await TaskManager.isTaskRegisteredAsync(TASK)) throw new Error("Background alerts unavailable");
    } else if (await TaskManager.isTaskRegisteredAsync(TASK)) {
      await BackgroundTask.unregisterTaskAsync(TASK);
    }
    for (const { request } of await Notifications.getPresentedNotificationsAsync()) {
      const data = request.content.data;
      if (data?.kind === SOCIAL_CHANNEL && (!enabled || data.owner !== id)) {
        await Notifications.dismissNotificationAsync(request.identifier);
      }
    }
  });
  syncing = operation.catch(() => undefined);
  return operation;
}

export async function saveSocialPrefs(id: string, next: SocialPrefs) {
  await writeLocal(PREFS, id, next);
  await syncSocialTask();
}
