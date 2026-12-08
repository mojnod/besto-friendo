import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ScheduleEntry } from "../data/airing-schedule";

/**
 * What the Up Next home screen widget shows: the next episodes of shows on your list, saved whenever the app loads the
 * schedule. The widget runs without the app open, so it reads this saved copy and never asks AniList itself.
 */
export type UpNextItem = { id: number; title: string; cover: string | null; episode: number | null; at: string; watching: boolean };
export type UpNextSnapshot = { savedAt: number; signedIn: boolean; items: UpNextItem[] };

export const UP_NEXT_KEY = "besto:widget:up-next:v1";
const KEEP = 12;

/** Shows you are watching come first; then planned ones; each in airing order. */
export function upNextItems(entries: readonly ScheduleEntry[], followed: ReadonlyMap<number, "plan" | "watching">, now = Date.now()): UpNextItem[] {
  const seen = new Set<number>();
  return entries
    .filter((entry) => followed.has(entry.id) && Date.parse(entry.at) > now)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .flatMap((entry) => seen.has(entry.id) || !seen.add(entry.id) ? [] : [{ id: entry.id, title: entry.title, cover: entry.cover ?? null, episode: entry.episode, at: entry.at, watching: followed.get(entry.id) === "watching" }])
    .sort((a, b) => Number(b.watching) - Number(a.watching) || Date.parse(a.at) - Date.parse(b.at))
    .slice(0, KEEP);
}

/** Episodes still to come, at the time the widget draws. */
export function upcoming(snapshot: UpNextSnapshot | null, now = Date.now()): UpNextItem[] {
  return (snapshot?.items ?? []).filter((item) => Date.parse(item.at) > now).sort((a, b) => Number(b.watching) - Number(a.watching) || Date.parse(a.at) - Date.parse(b.at));
}

export async function readUpNext(): Promise<UpNextSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(UP_NEXT_KEY);
    const value = raw ? JSON.parse(raw) as UpNextSnapshot : null;
    return value && Array.isArray(value.items) ? value : null;
  } catch { return null; }
}

export async function writeUpNext(snapshot: UpNextSnapshot): Promise<void> {
  await AsyncStorage.setItem(UP_NEXT_KEY, JSON.stringify(snapshot)).catch(() => undefined);
}

const BACKGROUND_KEY = "besto:widget:background:v2";

async function backgrounds(): Promise<Record<string, boolean>> {
  try {
    const value = JSON.parse((await AsyncStorage.getItem(BACKGROUND_KEY)) ?? "{}");
    return value && typeof value === "object" ? value as Record<string, boolean> : {};
  } catch { return {}; }
}

/**
 * Whether one widget draws its grainy wash behind the rows. Each widget on the home screen keeps its own choice, set from
 * the widget's Settings (hold the widget); on until you turn it off.
 */
export async function readWidgetBackground(widgetId: number): Promise<boolean> {
  return (await backgrounds())[String(widgetId)] !== false;
}

export async function writeWidgetBackground(widgetId: number, on: boolean): Promise<void> {
  const next = { ...(await backgrounds()), [String(widgetId)]: on };
  await AsyncStorage.setItem(BACKGROUND_KEY, JSON.stringify(next)).catch(() => undefined);
}

/** "Today 9:30 PM", "Tomorrow 1:00 AM", "Sat 11:00 PM". */
export function whenLabel(at: string, now = new Date()): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(date) - day(now)) / 86_400_000);
  const name = days === 0 ? "Today" : days === 1 ? "Tomorrow" : date.toLocaleDateString(undefined, { weekday: "short" });
  return `${name} ${time}`;
}
