import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Anime } from "../data/anime";

/**
 * What the Up Next home screen widget shows: the next episodes of shows on your list, saved whenever the app loads the
 * library. The widget runs without the app open, so it reads this saved copy and never asks AniList itself.
 */
export type UpNextItem = { id: number; title: string; cover: string | null; episode: number | null; at: string; watching: boolean };
export type UpNextSnapshot = { savedAt: number; signedIn: boolean; unavailable?: boolean; items: UpNextItem[] };

export const UP_NEXT_KEY = "besto:widget:up-next:v1";
const KEEP = 12;

type UpNextItemInput = Omit<UpNextItem, "watching" | "cover"> & { cover?: string };

/** The signed-in library already includes nextAiringEpisode, even with the calendar hidden. */
export function librarySnapshot(library: readonly Anime[] | null, signedIn: boolean, now = Date.now()): UpNextSnapshot {
  const followed = new Map<number, "plan" | "watching">();
  const entries: UpNextItemInput[] = [];
  if (signedIn) for (const show of library ?? []) {
    if (show.kind === "manga" || !show.nextEpisode || (show.status !== "planned" && show.status !== "watching")) continue;
    const at = show.nextEpisode.airingAt * 1000;
    if (!Number.isFinite(at) || at <= now || at > now + 7 * 86_400_000) continue;
    followed.set(show.id, show.status === "planned" ? "plan" : "watching");
    entries.push({ id: show.id, title: show.title, cover: show.cover, at: new Date(at).toISOString(), episode: show.nextEpisode.episode });
  }
  return { savedAt: now, signedIn, unavailable: signedIn && !library, items: upNextItems(entries, followed, now) };
}

/** Shows you are watching come first; then planned ones; each in airing order. */
export function upNextItems(entries: readonly UpNextItemInput[], followed: ReadonlyMap<number, "plan" | "watching">, now = Date.now()): UpNextItem[] {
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
