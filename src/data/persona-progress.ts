import { getCachedQuickLogLibrary } from "./quick-log";
import { BESTO_TYPE_MIN_TITLES, tasteCount } from "./besto-type/engine";
import { forgetBestoProfiles } from "./besto-type";

const listeners = new Set<() => void>();
let pending = false;
let drawers = 0;
let revealShownAt = 0;
const REVEAL_REPEAT_MS = 30_000;

/** The reveal screen opened. An unlock announced just after is not shown again. */
export function markPersonaRevealShown() {
  revealShownAt = Date.now();
  pending = false;
}

function announce() {
  if (Date.now() - revealShownAt < REVEAL_REPEAT_MS) { pending = false; return; }
  if (drawers || listeners.size === 0) { pending = true; return; }
  pending = false;
  listeners.forEach((listener) => listener());
}

// Quick Log dismisses itself after saving. Wait until it closes before navigating.
export function deferRevealWhileEditing() {
  drawers++;
  return () => {
    drawers--;
    if (pending && !drawers) announce();
  };
}

export function subscribePersonaUnlocked(listener: () => void): () => void {
  listeners.add(listener);
  if (pending) setTimeout(announce, 0);
  return () => { listeners.delete(listener); };
}

/** After a rating is added, changed or removed: Besto Types are recomputed, and the save that crossed the line reveals. */
export async function notePersonaProgress(userId: string, addedOne: boolean): Promise<void> {
  forgetBestoProfiles();
  const library = getCachedQuickLogLibrary(userId);
  if (!library) return;
  if (addedOne && tasteCount(library) === BESTO_TYPE_MIN_TITLES) announce();
}
