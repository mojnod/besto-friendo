import { notificationStrings } from "./languages";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { gql } from "./anilist/client";
import { preferredTitle, type MediaRow } from "./anilist/media";
import { readLocal, writeLocal } from "./local-store";
import { createKeyedCache } from "./keyed-cache";

/**
 * New-episode alerts without a push server. The phone asks AniList when the next episodes of the shows the member
 * follows will air and schedules a local notification for each one. Android keeps scheduled notifications while
 * the app is closed; they are rebuilt each time the app opens or the follows change, which keeps them current
 * when a broadcast moves.
 *
 * Only the next 14 days are scheduled, and at most 60 episodes, well inside Android's limit on pending alarms.
 */
export const AIRING_CHANNEL = "airing";
const HORIZON_SECONDS = 14 * 24 * 3600;
const MAX_SCHEDULED = 60;
const ALERT_KIND = "besto-airing";

export type AiringAlertPreferences = { enabled: boolean; minutesAfter: number };
export const DEFAULT_AIRING_ALERTS: AiringAlertPreferences = { enabled: true, minutesAfter: 0 };
const PREFS = "airing-alert-prefs";

export const readAiringAlertPreferences = (userId: string | null) => readLocal(PREFS, userId, DEFAULT_AIRING_ALERTS);
export const saveAiringAlertPreferences = (userId: string | null, prefs: AiringAlertPreferences) => writeLocal(PREFS, userId, prefs);

let channelReady: Promise<void> | null = null;
async function ensureChannel() {
  if (Platform.OS !== "android") return Promise.resolve();
  const t = await notificationStrings();
  channelReady ??= Notifications.setNotificationChannelAsync(AIRING_CHANNEL, {
    name: t("New episodes"),
    description: t("When an episode of a show you follow airs"),
    importance: Notifications.AndroidImportance.DEFAULT,
  }).then(() => undefined).catch(() => { channelReady = null; });
  return channelReady;
}

export async function notificationsAllowed(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted || Platform.OS !== "android") return granted;
  const channel = await Notifications.getNotificationChannelAsync(AIRING_CHANNEL);
  return channel?.importance !== Notifications.AndroidImportance.NONE;
}

export async function askForNotifications(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  await ensureChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

type ScheduleRow = { id: number; episode: number; airingAt: number; media: Pick<MediaRow, "id" | "title"> & { isAdult?: boolean | null } };
const ALERT_MEDIA_FRESH_MS = 6 * 60 * 60_000;
const mediaSchedules = createKeyedCache<ScheduleRow[]>({ name: "alert-media", version: 1, ttlMs: ALERT_MEDIA_FRESH_MS, maxEntries: 80, persist: true });
let generation = 0;
export function forgetAlertSchedules() {
  generation++;
  mediaSchedules.forget();
}

const SCHEDULE_QUERY = `query ($ids: [Int], $from: Int, $to: Int, $page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    airingSchedules(mediaId_in: $ids, airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
      id episode airingAt media { id title { romaji english native userPreferred } }
    }
  }
}`;

export async function upcomingEpisodes(mediaIds: number[], now = Math.floor(Date.now() / 1000)): Promise<ScheduleRow[]> {
  if (!mediaIds.length) return [];
  const serial = generation;
  const ids = [...new Set(mediaIds)].sort((a, b) => a - b);
  const entries = await Promise.all(ids.map((id) => mediaSchedules.read(String(id)).catch(() => null)));
  if (serial !== generation) return [];
  const byId = new Map<number, ScheduleRow[]>();
  const missing: number[] = [];
  ids.forEach((id, index) => {
    const entry = entries[index];
    if (entry && mediaSchedules.isFresh(entry)) byId.set(id, entry.value);
    else missing.push(id);
  });
  if (missing.length) {
    const startedAt = Date.now();
    const fetched = await downloadEpisodes(missing, now - 3600);
    if (serial !== generation) return [];
    const grouped = new Map<number, ScheduleRow[]>(missing.map((id) => [id, []]));
    for (const row of fetched) grouped.get(row.media.id)?.push(row);
    for (const [id, list] of grouped) {
      mediaSchedules.write(String(id), list, startedAt);
      byId.set(id, list);
    }
  }
  return ids
    .flatMap((id) => byId.get(id) ?? [])
    .filter((row) => row.airingAt > now)
    .sort((a, b) => a.airingAt - b.airingAt || a.media.id - b.media.id || a.episode - b.episode);
}

async function downloadEpisodes(ids: number[], now: number): Promise<ScheduleRow[]> {
  const rows: ScheduleRow[] = [];
  for (let page = 1; page <= 3; page++) {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; airingSchedules: ScheduleRow[] } }>(SCHEDULE_QUERY, { ids, from: now, to: now + HORIZON_SECONDS, page }, { priority: "background", cacheTags: [] });
    rows.push(...data.Page.airingSchedules);
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return rows;
}

/** Replaces every airing alert this app scheduled with ones for `mediaIds`' upcoming episodes. */
let rescheduling = Promise.resolve();
export function rescheduleAiringAlerts(mediaIds: number[], prefs: AiringAlertPreferences): Promise<number> {
  const request = rescheduling.then(() => rebuildAlerts(mediaIds, prefs));
  rescheduling = request.then(() => undefined, () => undefined);
  return request;
}

async function rebuildAlerts(mediaIds: number[], prefs: AiringAlertPreferences): Promise<number> {
  if (Platform.OS === "web") return 0;
  const enabled = prefs.enabled && mediaIds.length > 0 && await notificationsAllowed();
  // Leave existing alarms in place if fetching the replacement schedule fails.
  const episodes = enabled ? (await upcomingEpisodes(mediaIds, Math.floor(Date.now() / 1000) - prefs.minutesAfter * 60)).slice(0, MAX_SCHEDULED) : [];
  const t = await notificationStrings();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const obsolete = new Set(scheduled.filter((item) => item.content.data?.kind === ALERT_KIND));
  if (enabled) await ensureChannel();
  let count = 0;
  let failed = false;
  for (const row of episodes) {
    const at = (row.airingAt + prefs.minutesAfter * 60) * 1000;
    if (at <= Date.now()) continue;
    const body = t("Episode {n} is out now.").replace("{n}", String(row.episode));
    const existing = scheduled.find(({ content: { data, body: previous } }) => previous === body && data?.kind === ALERT_KIND
      && data.mediaId === row.media.id && data.episode === row.episode && data.at === at);
    if (existing) {
      obsolete.delete(existing);
      count++;
      continue;
    }
    const title = preferredTitle(row.media.title);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${title}`,
        body,
        data: { kind: ALERT_KIND, at, url: `besto://anime/${row.media.id}`, mediaId: row.media.id, episode: row.episode },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: AIRING_CHANNEL },
    }).then(() => { count++; }).catch(() => { failed = true; });
  }
  if (failed) throw new Error("Some episode alerts could not be scheduled.");
  await Promise.all([...obsolete].map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)));
  return count;
}
