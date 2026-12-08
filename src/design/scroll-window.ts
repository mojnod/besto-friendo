// No imports, so it runs under node --test.
//
// A long list of fixed-height rows inside a scroll view that holds other things too (the profile's header and tabs).
// FlatList cannot do this: it has to be the scroll view. So the list measures where it sits and builds only the rows
// near the screen, with spacers standing in for the rest, so the scroll extent is the real one.

/** Rows built beyond the screen on each side, so a flick shows them already drawn. */
export const WINDOW_OVERSCAN = 8;
/** The first built row moves in steps of this many rows, so the list re-renders every few rows, not every one. */
export const WINDOW_STEP = 4;
/** A list this short is built whole: there is nothing to save and nothing to get wrong. */
export const WINDOW_MIN_ROWS = 36;

/** The index of the row at the top of the screen (negative while the list is still below it). */
export function firstVisibleRow(input: { offset: number; listTop: number; rowHeight: number }): number {
  const { offset, listTop, rowHeight } = input;
  if (!(rowHeight > 0)) return 0;
  return Math.floor((offset - listTop) / rowHeight);
}

/** How many rows fit the screen, counting one partly in view. */
export const visibleRowCount = (viewportHeight: number, rowHeight: number): number =>
  rowHeight > 0 && viewportHeight > 0 ? Math.ceil(viewportHeight / rowHeight) + 1 : 0;

/**
 * The rows to build, [start, end), for a first visible row. The first row is rounded down to a step first, so the
 * window is the same for every scroll position within it.
 */
export function rowRange(input: { first: number; visibleRows: number; total: number }): { start: number; end: number } {
  const { first, visibleRows, total } = input;
  if (!(total > 0)) return { start: 0, end: 0 };
  const stepped = Math.floor(first / WINDOW_STEP) * WINDOW_STEP;
  const start = Math.max(0, Math.min(total, stepped - WINDOW_OVERSCAN));
  const end = Math.max(start, Math.min(total, stepped + visibleRows + WINDOW_OVERSCAN + WINDOW_STEP));
  return { start, end };
}

/** What the list builds before it has measured where it is: the top of it, enough to fill a screen. */
export function initialRange(total: number, viewportHeight: number, rowHeight: number): { start: number; end: number } {
  const rows = visibleRowCount(viewportHeight, rowHeight) || 14;
  return { start: 0, end: Math.max(0, Math.min(total, rows + WINDOW_OVERSCAN)) };
}

const nextFrame = (run: () => void) => typeof requestAnimationFrame === "function" ? requestAnimationFrame(run) : setTimeout(run, 16);

/**
 * The scroll position as something React can subscribe to; read by the list, written by the screen's scroll handler.
 *
 * `get` is current at once, but listeners hear about a change on the next frame, once however many writes came first.
 * A subscriber (useSyncExternalStore) re-renders at the highest priority, so telling it inside the writer's own call
 * let a write made during a commit start another commit, and so on: the profile screen crashed with "Maximum update
 * depth exceeded" from here (v0.2.0, 2026-10-21). A frame later the write is its own task and cannot feed a chain.
 */
export function createOffsetStore(schedule: (run: () => void) => unknown = nextFrame) {
  let offset = 0;
  let pending = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    pending = false;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => offset,
    set(next: number) {
      if (next === offset) return;
      offset = next;
      if (pending) return;
      pending = true;
      schedule(notify);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
