import type { Anime, MediaKind } from "./anime";
import type { EntryChanges } from "./anilist/library";
import { isoToFuzzy } from "./anilist/media";

export type QuickLogStatus = "plan" | "watching" | "completed" | "paused" | "dropped" | null;
export type QuickLogEntry = {
  score: number | null;
  status: QuickLogStatus;
  favorite: boolean;
  /** Episodes watched, or chapters read for manga. */
  episodes: number;
  following: boolean;
};

export function isQuickLogPickerEligible(anime: Anime) {
  return anime.score == null || anime.status !== "completed";
}

export function quickLogPickerPriority(anime: Anime) {
  if (anime.status === "watching") return 0;
  if (anime.score == null) return 1;
  return 2;
}

/** Library display status. A row without a status stays empty: it is neither planned nor completed. */
export function libraryStatus(status: string | null | undefined): Anime["status"] {
  if (status === "paused") return "on_hold";
  if (status === "plan") return "planned";
  if (status === "watching" || status === "completed" || status === "dropped") return status;
  return null;
}

export const emptyQuickLogEntry: QuickLogEntry = { score: null, status: null, favorite: false, episodes: 0, following: false };
/** No status, rating, progress or favorite: the title leaves the AniList list. */
export function isEmptyQuickLogEntry(entry: QuickLogEntry) {
  return entry.score == null && entry.status == null && !entry.favorite && entry.episodes === 0;
}
/** The changes that take a title out of the library. */
export const REMOVE_FROM_LIBRARY = { score: null, status: null, favorite: false, episodes: 0 } satisfies Partial<QuickLogEntry>;
/** Undoing Watched also clears the progress filled by completion; ratings and favorites stay. */
export const CLEAR_WATCH_STATUS = { status: null, episodes: 0 } satisfies Partial<QuickLogEntry>;

export function quickWatchStep(status: QuickLogStatus | undefined, kind: MediaKind = "anime") {
  const reading = kind === "manga";
  if (status === "completed") return { label: "Completed", next: "rewatch", action: reading ? "Start a reread" : "Start a rewatch", notice: reading ? "Reread started" : "Rewatch started" } as const;
  if (status === "watching") return { label: reading ? "Reading" : "Watching", next: "completed", action: "Mark completed", notice: "Marked completed" } as const;
  return { label: status === "paused" ? "Paused" : status === "dropped" ? "Dropped" : "Not started", next: "watching", action: reading ? "Start reading" : "Start watching", notice: reading ? "Marked reading" : "Marked watching" } as const;
}

/** Log the next episode (or chapter) with the same capped progress and completion rules in every tracker. */
export function nextQuickLogProgress(anime: Pick<Anime, "episodes" | "watched">) {
  return anime.episodes > 0 ? Math.min(anime.watched + 1, anime.episodes) : anime.watched + 1;
}

export type QuickLogWatch = { repeating?: boolean; startDate: string; endDate: string; sequence: number; updatedAt: string | null; startedAt: string | null; completedAt: string | null };
export type QuickLogWatchSession = QuickLogWatch & { id: string; createdAt?: string | null };

export function quickLogWatchLabel(sequence: number) {
  return sequence === 1 ? "Original watch" : `Rewatch ${sequence - 1}`;
}

/** Dates are calendar days. */
export function quickLogDateError(startDate: string, endDate: string): string | null {
  for (const [label, value] of [["Start", startDate], ["End", endDate]]) {
    if (value && (value.startsWith("0000-") || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + "T00:00:00Z")) || new Date(value + "T00:00:00Z").toISOString().slice(0, 10) !== value)) return `${label} date must be a valid date in YYYY-MM-DD format.`;
  }
  return startDate && endDate && endDate < startDate ? "End date must be on or after the start date." : null;
}

export function quickLogDateChanges(previous: QuickLogWatch, startDate: string, endDate: string): Pick<EntryChanges, "startedAt" | "completedAt"> {
  const changes: Pick<EntryChanges, "startedAt" | "completedAt"> = {};
  if (startDate !== previous.startDate) changes.startedAt = isoToFuzzy(startDate);
  if (endDate !== previous.endDate) changes.completedAt = isoToFuzzy(endDate);
  return changes;
}
