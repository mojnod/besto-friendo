/** Move an entire section, including its visibility and contents, without mutating the draft. */
export function reorderSection<T>(rows: readonly T[], from: number, to: number): T[] {
  const next = [...rows];
  if (from < 0 || from >= rows.length || to < 0 || to >= rows.length || from === to) return next;
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
}

/** Cross half of each neighbouring slot to move into it. Handles expanded, unequal-height cards. */
export function sectionDropIndex(heights: readonly number[], from: number, delta: number, gap: number): number {
  let target = from;
  let distance = 0;
  const direction = delta < 0 ? -1 : 1;
  for (let index = from + direction; index >= 0 && index < heights.length; index += direction) {
    const slot = heights[index] + gap;
    if (Math.abs(delta) < distance + slot / 2) break;
    target = index;
    distance += slot;
  }
  return target;
}

/** Pixels per frame near a scroll viewport's edges, capped to keep the drag controllable. */
export function sectionScrollStep(pointerY: number, top: number, height: number): number {
  const edge = Math.min(72, height / 4);
  if (edge <= 0) return 0;
  if (pointerY < top + edge) return -12 * Math.min(1, (top + edge - pointerY) / edge);
  if (pointerY > top + height - edge) return 12 * Math.min(1, (pointerY - top - height + edge) / edge);
  return 0;
}
