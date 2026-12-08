// What the Home rail shows when a list of picks arrives: the order the member is already looking at is kept.
//
// The server ranks the picks from scratch every time, and a rating changes that ranking (it is their taste). A list
// swapped in whole after Quick Log made the next card jump, move down or vanish: someone who rated a pick came back
// to a different set of cards than the ones queued behind it. Cards on screen keep their place and only picks that are
// new are added after them.
//
// Generic over the item so it needs no imports and runs under node --test.

type Pick = { anime: { id: number } };

/** The current picks in their order, then any pick in `next` that is not already shown. */
export function mergeKeepingOrder<T extends Pick>(current: readonly T[], next: readonly T[]): T[] {
  if (!current.length) return [...next];
  const shown = new Set(current.map((item) => item.anime.id));
  return [...current, ...next.filter((item) => !shown.has(item.anime.id))];
}

/** A list the device saved paints only into an empty rail: it must not replace cards that are already in view. */
export function paintSaved<T extends Pick>(current: readonly T[], saved: readonly T[], resolved: ReadonlySet<number>): T[] {
  if (current.length) return [...current];
  return saved.filter((item) => !resolved.has(item.anime.id));
}

/**
 * A freshly ranked list arrives. Picks already on screen stay where they are (minus any the member has since dealt
 * with), and the new ones follow. A card that was queued next stays next.
 */
export function receiveFresh<T extends Pick>(current: readonly T[], fresh: readonly T[], resolved: ReadonlySet<number>): T[] {
  const byId = new Map(fresh.map((item) => [item.anime.id, item]));
  return mergeKeepingOrder(
    current.filter((item) => !resolved.has(item.anime.id)).map((item) => byId.get(item.anime.id) ?? item),
    fresh.filter((item) => !resolved.has(item.anime.id)),
  );
}
