/**
 * Whether two maps or sets hold the same entries. State set to a new but identical Map or Set still redraws everything
 * that reads it; keeping the old one when nothing changed lets React skip the redraw.
 */
export function sameEntries<K, V>(a: ReadonlyMap<K, V> | ReadonlySet<K>, b: ReadonlyMap<K, V> | ReadonlySet<K>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  if (a instanceof Map && b instanceof Map) {
    for (const [key, value] of a) if (!b.has(key) || !Object.is(b.get(key), value)) return false;
    return true;
  }
  for (const key of a.keys()) if (!(b as ReadonlySet<K>).has(key)) return false;
  return true;
}

/** A setState updater that keeps the current value when the next one holds the same entries. */
export const keepIfSame = <T extends ReadonlyMap<unknown, unknown> | ReadonlySet<unknown>>(next: T) => (current: T) => sameEntries(current, next) ? current : next;

/**
 * A setState updater that keeps the current value when the next one would serialise the same: for lists read again
 * from the network (the library, the airing schedule) that come back unchanged as new arrays.
 */
export const keepIfSameJson = <T,>(next: T) => (current: T) => current === next || JSON.stringify(current) === JSON.stringify(next) ? current : next;
