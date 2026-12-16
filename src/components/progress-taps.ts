import { useCallback, useEffect, useRef, useState } from "react";
import type { Anime } from "../data/anime";
import { logQuickLogProgressTo, nextQuickLogProgress, type QuickLogEntry } from "../data/quick-log";
import { latestReportedChapter } from "../data/reported-chapter";
import { showDialog } from "../design/dialog";

/** A pause this long after the last tap saves the count: tapping five times quickly is one write, not five. */
export const PROGRESS_SETTLE_MS = 800;

type Run = { anime: Anime; from: number; target: number; timer: ReturnType<typeof setTimeout> | null; saving: boolean };
export type ProgressSaved = { anime: Anime; from: number; entry: QuickLogEntry };

/**
 * The log (+) buttons. Each tap moves the shown episode on at once and never waits for AniList; when the taps stop,
 * the total is saved in one write, and taps made while that write is out are saved right after it. A failed save
 * puts the shown progress back to what the list has.
 */
export function useProgressTaps({ onSaved, onError }: { onSaved: (saved: ProgressSaved) => void; onError: (message: string) => void }) {
  const runs = useRef(new Map<number, Run>());
  const [shown, setShown] = useState<ReadonlyMap<number, number>>(() => new Map());
  const latest = useRef({ onSaved, onError });
  useEffect(() => { latest.current = { onSaved, onError }; });
  const paint = useCallback(() => setShown(new Map([...runs.current].map(([id, run]) => [id, run.target]))), []);

  // Saves a title's count; taps made while it saves go out in a further write. Held in a ref so it can call itself.
  const flushRef = useRef<(id: number) => Promise<void>>(async () => undefined);
  const flush = useCallback(async (id: number) => {
    const run = runs.current.get(id);
    if (!run || run.saving) return;
    if (run.timer) clearTimeout(run.timer);
    run.timer = null;
    run.saving = true;
    const goal = run.target;
    try {
      const result = await logQuickLogProgressTo(run.anime, goal);
      if (result) latest.current.onSaved({ anime: run.anime, from: run.from, entry: result.entry });
      run.saving = false;
      // More taps came in while this one was saving: they go out next, counted on from here.
      if (run.target !== goal) { run.from = result?.entry.episodes ?? goal; void flushRef.current(id); return; }
      runs.current.delete(id);
    } catch (cause) {
      runs.current.delete(id);
      latest.current.onError(cause instanceof Error ? cause.message : "Your progress could not be saved.");
    }
    paint();
  }, [paint]);
  useEffect(() => { flushRef.current = flush; }, [flush]);

  // Leaving the screen mid-count still saves what was tapped.
  useEffect(() => () => { for (const id of runs.current.keys()) void flush(id); }, [flush]);

  /** The episode the list should show for this title right now, taps included. */
  const progressOf = useCallback((anime: Anime) => shown.get(anime.id) ?? anime.watched, [shown]);
  const saving = useCallback((anime: Anime) => shown.has(anime.id), [shown]);
  /** The same count for event handlers, read straight from the taps so a fast hold never steps from a stale render. */
  const counted = useCallback((anime: Anime) => runs.current.get(anime.id)?.target ?? anime.watched, []);

  const tap = useCallback((anime: Anime) => {
    const run = runs.current.get(anime.id) ?? { anime, from: anime.watched, target: anime.watched, timer: null, saving: false };
    const next = nextQuickLogProgress({ episodes: anime.episodes, watched: run.target });
    if (next === run.target) return false;
    run.target = next;
    runs.current.set(anime.id, run);
    paint();
    if (run.timer) clearTimeout(run.timer);
    run.timer = setTimeout(() => void flush(anime.id), PROGRESS_SETTLE_MS);
    return true;
  }, [flush, paint]);

  return { tap, progressOf, saving, counted };
}

/** "Episode 7 logged", or "Episodes 4–7 logged" when several were tapped in one go. */
export function progressNotice(unit: string, from: number, to: number) {
  const Unit = unit.charAt(0).toUpperCase() + unit.slice(1);
  return to - from > 1 ? `${Unit}s ${from + 1}–${to} logged` : `${Unit} ${to} logged`;
}

/** A tap past the latest chapter readers have logged: asked first, since the count is an estimate and can lag a day. */
export function askChapterNotOut(anime: Anime, watched: number, log: () => void) {
  const latest = latestReportedChapter(anime);
  showDialog(`Chapter ${watched + 1} may not be out yet`, `Readers on AniList are up to chapter ${latest ?? watched} of ${anime.title}.`, [
    { text: "Cancel", style: "cancel" },
    { text: "Log anyway", onPress: log },
  ]);
}
