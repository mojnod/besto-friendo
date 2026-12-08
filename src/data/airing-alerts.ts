import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { gql } from "./anilist/client";
import { preferredTitle, type MediaRow } from "./anilist/media";
import { readLocal, writeLocal } from "./local-store";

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
function ensureChannel() {
  if (Platform.OS !== "android") return Promise.resolve();
  channelReady ??= Notifications.setNotificationChannelAsync(AIRING_CHANNEL, {
    name: "New episodes",
    description: "When an episode of a show you follow airs",
    importance: Notifications.AndroidImportance.DEFAULT,
  }).then(() => undefined).catch(() => { channelReady = null; });
  return channelReady;
}

export async function notificationsAllowed(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const { granted } = await Notifications.getPermissionsAsync();
  return granted;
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
  const rows: ScheduleRow[] = [];
  for (let page = 1; page <= 3; page++) {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; airingSchedules: ScheduleRow[] } }>(SCHEDULE_QUERY, { ids: mediaIds, from: now, to: now + HORIZON_SECONDS, page });
    rows.push(...data.Page.airingSchedules);
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return rows;
}

/** Replaces every airing alert this app scheduled with ones for `mediaIds`' upcoming episodes. */
export async function rescheduleAiringAlerts(mediaIds: number[], prefs: AiringAlertPreferences): Promise<number> {
  if (Platform.OS === "web") return 0;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((item) => item.content.data?.kind === ALERT_KIND).map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)));
  if (!prefs.enabled || !mediaIds.length || !(await notificationsAllowed())) return 0;
  await ensureChannel();
  const episodes = (await upcomingEpisodes(mediaIds)).slice(0, MAX_SCHEDULED);
  let count = 0;
  for (const row of episodes) {
    const at = (row.airingAt + prefs.minutesAfter * 60) * 1000;
    if (at <= Date.now() + 30_000) continue;
    const title = preferredTitle(row.media.title);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${title}`,
        body: `Episode ${row.episode} is out now.`,
        data: { kind: ALERT_KIND, url: `besto://anime/${row.media.id}`, mediaId: row.media.id, episode: row.episode },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: AIRING_CHANNEL },
    }).then(() => { count++; }).catch(() => undefined);
  }
  return count;
}
