import type { Anime } from "./anime";
import { cycleQuickWatchStatus, loadQuickLogEntry, quickWatchStep, saveQuickLogEntry, type QuickLogEntry } from "./quick-log";

/**
 * The title sheet's one-tap changes (Watching, Like, Watchlist, Remove, a rating) show the moment they are tapped and
 * save to AniList behind that. Waiting for the round trip first made every button feel stuck for a second.
 *
 * Taps made while a save is still out queue up per title, each saving from the entry the one before it stored, so two
 * quick taps cannot race each other. When a save fails, the entry is read back from AniList (or put back as it was),
 * and the error goes to the caller.
 */
export type EntryChange = Partial<QuickLogEntry> | "cycle";

type Apply = {
  userId: string;
  anime: Pick<Anime, "id" | "kind" | "airing" | "episodes">;
  /** The entry as it is on screen now. */
  shown: QuickLogEntry;
  change: EntryChange;
  ratingSource?: "predicted";
  /** Draws an entry: first the expected one, then what AniList stored. */
  show: (entry: QuickLogEntry) => void;
};

export function createEntryActionQueue() {
  const chains = new Map<number, Promise<QuickLogEntry | null>>();
  return async function apply({ userId, anime, shown, change, ratingSource, show }: Apply): Promise<QuickLogEntry> {
    // The watch button's next step is worked out from what the member saw when they tapped it.
    const step = change === "cycle" ? quickWatchStep(shown.status, anime.kind) : null;
    const patch: Partial<QuickLogEntry> | "rewatch" = step ? (step.next === "rewatch" ? "rewatch" : { status: step.next }) : change as Partial<QuickLogEntry>;
    show(patch === "rewatch" ? { ...shown, status: "watching", episodes: 0 } : { ...shown, ...patch });
    const run = (chains.get(anime.id) ?? Promise.resolve(shown)).then((previous) => {
      if (!previous) throw new Error("This change could not be saved.");
      return patch === "rewatch"
        ? cycleQuickWatchStatus(userId, anime as Anime, previous)
        : saveQuickLogEntry(userId, anime.id, previous, { ...previous, ...patch }, Boolean(anime.airing), anime.episodes, { ratingSource });
    });
    const settled = run.then((stored) => stored, () => null);
    chains.set(anime.id, settled);
    const last = () => chains.get(anime.id) === settled;
    try {
      const stored = await run;
      // A later tap is already on screen: its own save will draw the final entry.
      if (last()) { chains.delete(anime.id); show(stored); }
      return stored;
    } catch (cause) {
      if (last()) {
        chains.delete(anime.id);
        void loadQuickLogEntry(userId, anime.id).then(show, () => show(shown));
      }
      throw cause;
    }
  };
}
