import type { Anime } from "./anime";
import { getCachedQuickLogEntry, isEmptyQuickLogEntry, loadQuickLogEntry, REMOVE_FROM_LIBRARY, saveQuickLogEntry, type QuickLogEntry } from "./quick-log";
import { UNRELEASED_MESSAGE } from "./release";

/**
 * One change applied to many titles from the library's select mode: mark watched, like, rate, or remove from the
 * library (clearing everything deletes the row, as the rate sheet's Remove does).
 * Each title saves through the same guarded save_quick_log call the rate/log menu uses, from that title's own
 * current entry, so a title already in that state is skipped and the server's conflict check still applies.
 * Saves running side by side reach AniList together as one batched mutation (anilist/library.ts saveEntry), so
 * enough of them run at once to fill a batch.
 */
export type BulkChange = { kind: "watched" } | { kind: "like" } | { kind: "rate"; score: number } | { kind: "remove" };
export type BulkResult = { saved: number; skipped: number; failed: { anime: Anime; message: string }[] };

/** How many titles save at once: one batched AniList write (anilist/library.ts WRITE_BATCH) per round. */
export const BULK_CONCURRENCY = 10;

/** The entry after the change, or null when the title already has it. */
export function bulkNext(entry: QuickLogEntry, change: BulkChange): QuickLogEntry | null {
  if (change.kind === "remove") return isEmptyQuickLogEntry(entry) ? null : { ...entry, ...REMOVE_FROM_LIBRARY };
  const next = change.kind === "watched" ? { ...entry, status: "completed" as const }
    : change.kind === "like" ? { ...entry, favorite: true }
      : { ...entry, score: change.score };
  return next.status === entry.status && next.favorite === entry.favorite && next.score === entry.score ? null : next;
}

/** What the change does, for the confirmation and the notice ("Marked 12 as watched"). */
export function bulkLabel(change: BulkChange, count: number): string {
  const titles = `${count} ${count === 1 ? "title" : "titles"}`;
  return change.kind === "watched" ? `Marked ${titles} as watched`
    : change.kind === "remove" ? `Removed ${titles} from your library`
      : change.kind === "like" ? `Liked ${titles}`
        : `Rated ${titles} ${change.score}`;
}

export async function applyBulkChange(userId: string, titles: readonly Anime[], change: BulkChange, onProgress?: (done: number) => void): Promise<BulkResult> {
  const result: BulkResult = { saved: 0, skipped: 0, failed: [] };
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < titles.length) {
      const anime = titles[next++];
      try {
        const entry = getCachedQuickLogEntry(userId, anime.id) ?? await loadQuickLogEntry(userId, anime.id);
        const changed = bulkNext(entry, change);
        if (!changed) result.skipped++;
        else if (anime.unreleased && (change.kind === "watched" || change.kind === "rate")) result.failed.push({ anime, message: UNRELEASED_MESSAGE });
        else { await saveQuickLogEntry(userId, anime.id, entry, changed, Boolean(anime.airing), anime.episodes); result.saved++; }
      } catch (cause) {
        result.failed.push({ anime, message: cause instanceof Error ? cause.message : "Could not be saved." });
      }
      onProgress?.(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(BULK_CONCURRENCY, titles.length) }, worker));
  return result;
}
