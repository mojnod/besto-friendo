import type { MediaKind } from "./anime";
import { deletePost } from "./anilist/activity";
import { invalidateFeeds } from "./feed-cache";
import { fetchListActivity, historyFromActivity, type HistoryEntry } from "./title-history";

export type DiaryEntry = HistoryEntry & { animeId: number; mediaKind: MediaKind; title: string; cover: string | null; day: string; episodeFrom?: number; /** Every AniList activity a merged line stands for. */ activityIds?: number[] };
export type DiaryShowDay = Pick<DiaryEntry, "animeId" | "mediaKind" | "title" | "cover" | "day" | "at" | "dateOnly"> & { id: string; activities: DiaryEntry[] };
export type DiaryDay<T = DiaryEntry> = { day: string; entries: T[] };
let dayFormat: { timeZone: string; formatter: Intl.DateTimeFormat } | undefined;

export function diaryMonth(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function shiftDiaryMonth(month: string, amount: number): string {
  const date = new Date(`${month}-15T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 7);
}

/** Timestamped activity uses the device's calendar day; manually entered dates keep their day. */
export function diaryDay(entry: Pick<HistoryEntry, "at" | "dateOnly">, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  if (entry.dateOnly) return entry.at.slice(0, 10);
  if (dayFormat?.timeZone !== timeZone) dayFormat = { timeZone, formatter: new Intl.DateTimeFormat("en", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }) };
  const parts = dayFormat.formatter.formatToParts(new Date(entry.at));
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** One show appears once on each calendar day, even when its updates span several sittings. */
export function groupDiaryShows(entries: readonly DiaryEntry[]): DiaryShowDay[] {
  const shows = new Map<string, DiaryEntry[]>();
  for (const entry of entries) {
    const key = `${entry.day}:${entry.animeId}`;
    const group = shows.get(key) ?? [];
    group.push(entry); shows.set(key, group);
  }
  return [...shows].map(([id, rows]) => {
    const ordered = [...rows].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
    const timed = ordered.filter((entry) => !entry.dateOnly);
    const latest = (timed.length ? timed : ordered).at(-1)!;
    const episodes = new Map<string, DiaryEntry[]>();
    const activities: DiaryEntry[] = [];
    for (const entry of ordered) {
      if (entry.kind !== "episode" || typeof entry.to !== "number" || !Number.isInteger(entry.to) || entry.to < 1 || entry.label.startsWith("Back to episode ")) {
        activities.push(entry); continue;
      }
      // A first watch and each rewatch have independent episode numbering.
      const key = `${entry.sessionSequence ?? 1}:${Boolean(entry.rewatch)}`;
      const group = episodes.get(key) ?? [];
      group.push(entry); episodes.set(key, group);
    }
    for (const group of episodes.values()) {
      const last = group[group.length - 1];
      const ranges = group.map((entry): [number, number] => {
        const to = entry.to ?? 0;
        return [entry.episodeFrom != null && entry.episodeFrom > 0 && entry.episodeFrom <= to ? entry.episodeFrom : to, to];
      }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const merged: [number, number][] = [];
      for (const range of ranges) {
        const previous = merged.at(-1);
        if (previous && range[0] <= previous[1] + 1) previous[1] = Math.max(previous[1], range[1]);
        else merged.push([...range]);
      }
      const numbers = merged.map(([from, to]) => from === to ? String(to) : `${from}–${to}`).join(", ");
      const singular = merged.length === 1 && merged[0][0] === merged[0][1];
      const ids = group.flatMap((entry) => entry.activityId != null ? [entry.activityId] : []);
      const manga = /^(Read|Reread) /.test(last.label);
      const verb = manga ? last.rewatch ? "Reread" : "Read" : last.rewatch ? "Rewatched" : "Watched";
      const unit = manga ? "chapter" : "episode";
      activities.push({ ...last, activityIds: ids, label: `${verb} ${singular ? unit : `${unit}s`} ${numbers}` });
    }
    activities.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
    return { id, animeId: latest.animeId, mediaKind: latest.mediaKind ?? "anime", title: latest.title, cover: latest.cover, day: latest.day, at: latest.at, dateOnly: latest.dateOnly, activities };
  }).sort((a, b) => b.day.localeCompare(a.day) || Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
}

export function groupDiaryDays<T extends { day: string }>(entries: readonly T[]): DiaryDay<T>[] {
  const days = new Map<string, T[]>();
  for (const entry of entries) {
    const list = days.get(entry.day) ?? [];
    list.push(entry); days.set(entry.day, list);
  }
  return [...days].map(([day, rows]) => ({ day, entries: rows }));
}

/**
 * One calendar month of the member's AniList list activity: episodes and chapters logged, starts, finishes and drops.
 * AniList does not record score changes as activity, so the diary has no ratings.
 */
export async function loadWatchDiary(userId: string, month: string, timeZone?: string): Promise<DiaryEntry[]> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month.startsWith("0000")) throw new Error("Choose a valid month.");
  const [year, number] = month.split("-").map(Number);
  // A day either side, so the device's calendar day decides which month an activity near midnight belongs to.
  const since = Math.floor(new Date(year, number - 1, 0).getTime() / 1000);
  const until = Math.floor(new Date(year, number, 2).getTime() / 1000);
  const rows = await fetchListActivity({ userId, since, until, maxPages: 10 });
  const entries: DiaryEntry[] = [];
  for (const { row, media } of rows) {
    const entry = historyFromActivity(row, media?.kind === "manga");
    if (!entry || !media) continue;
    const day = diaryDay(entry, timeZone);
    if (!day.startsWith(`${month}-`)) continue;
    entries.push({ ...entry, animeId: media.id, mediaKind: media.kind === "manga" ? "manga" : "anime", title: media.title, cover: media.cover ?? null, day, ...(entry.kind === "episode" && entry.to != null ? { episodeFrom: entry.from ?? entry.to } : {}) });
  }
  return entries.sort((a, b) => b.day.localeCompare(a.day) || Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
}

/** What a diary card's options can delete: its ratings, or the episodes of one watch (`sessionSequence`), or both. */
export type DiaryDeletion = { ratings: boolean; episodes: boolean; sessionSequence?: number };

/** The device's calendar day as the time range the diary grouped it by, midnight to midnight. */
export function diaryDayRange(day: string): { since: string; until: string } {
  const [year, month, date] = day.split("-").map(Number);
  return { since: new Date(year, month - 1, date).toISOString(), until: new Date(year, month - 1, date + 1).toISOString() };
}

/**
 * Deletes a show's activity on one diary day from AniList: its logged episodes (of one watch, when `sessionSequence`
 * says which) and its status updates. The list entry itself (status, progress, score) stays as it is.
 */
export async function deleteDiaryActivity(card: Pick<DiaryShowDay, "animeId" | "day" | "activities">, what: DiaryDeletion): Promise<number> {
  if (!what.ratings && !what.episodes) return 0;
  const doomed = (card.activities ?? []).filter((entry) => (what.episodes && entry.kind === "episode" && (what.sessionSequence == null || entry.sessionSequence === what.sessionSequence))
    || (what.ratings && (entry.kind === "rated" || entry.kind === "rating")));
  const ids = [...new Set(doomed.flatMap((entry) => entry.activityIds ?? (entry.activityId != null ? [entry.activityId] : [])))];
  let deleted = 0;
  for (const id of ids) {
    await deletePost(String(id));
    deleted += 1;
  }
  if (deleted) invalidateFeeds();
  return deleted;
}
