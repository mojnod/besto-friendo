import { getCachedQuickLogLibrary } from "./quick-log";
import { BESTO_TYPE_MIN_TITLES, tasteCount } from "./besto-type/engine";
import { forgetBestoProfiles } from "./besto-type";

/**
 * Unlocking Besto Type from wherever the rating happens. A member gets a Besto Type once BESTO_TYPE_MIN_TITLES
 * titles on their list say something about their taste (watched, read, rated or favourited). Every save comes
 * through here, and the save that crosses the line opens the reveal.
 */
export const PERSONA_UNLOCK_ACTIONS = BESTO_TYPE_MIN_TITLES;

const knownCounts = new Map<string, number>();
const listeners = new Set<() => void>();
let holds = 0;
let pending = false;
let revealShownAt = 0;
const REVEAL_REPEAT_MS = 30_000;

/** The reveal screen opened. An unlock announced just after is not shown again. */
export function markPersonaRevealShown() {
  revealShownAt = Date.now();
  pending = false;
}

function announce() {
  if (Date.now() - revealShownAt < REVEAL_REPEAT_MS) { pending = false; return; }
  if (holds > 0 || listeners.size === 0) { pending = true; return; }
  pending = false;
  listeners.forEach((listener) => listener());
}

export function subscribePersonaUnlocked(listener: () => void): () => void {
  listeners.add(listener);
  if (pending && holds === 0) setTimeout(announce, 0);
  return () => { listeners.delete(listener); };
}

/** Keep reveals back while a screen runs (Quick Rate shows its own at the end). */
export function holdPersonaReveal(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    if (holds === 0 && pending) announce();
  };
}

export function takePendingPersonaReveal(): boolean {
  const was = pending;
  pending = false;
  return was;
}

export function crossedPersonaUnlock(previous: number | undefined, count: number, addedOne: boolean): boolean {
  if (count < PERSONA_UNLOCK_ACTIONS) return false;
  if (previous != null) return previous < PERSONA_UNLOCK_ACTIONS;
  return addedOne && count === PERSONA_UNLOCK_ACTIONS;
}

/** After a rating is added, changed or removed: Besto Types are recomputed, and the save that crossed the line reveals. */
export async function notePersonaProgress(userId: string, addedOne: boolean): Promise<void> {
  forgetBestoProfiles();
  const library = getCachedQuickLogLibrary(userId);
  if (!library) return;
  const count = tasteCount(library);
  const previous = knownCounts.get(userId);
  knownCounts.set(userId, count);
  if (crossedPersonaUnlock(previous, count, addedOne)) announce();
}
