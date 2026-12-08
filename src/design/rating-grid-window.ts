export const RATING_GRID_GAP = 6;
export const RATING_TIER_GAP = 12;
export function ratingScrollOffset(offset: number, direction: -1 | 1, contentHeight: number, viewportHeight: number): number {
  return Math.min(Math.max(0, contentHeight - viewportHeight), Math.max(0, offset + direction * 46));
}
export type RatingTierLayout = { score: number; top: number; height: number; gridTop: number; gridHeight: number; rows: number };

/** Full geometry exists for every tier, even when its posters are outside the render window. */
export function ratingTierLayouts(tiers: readonly { score: number; count: number }[], columns: number, posterWidth: number, editing: boolean, headers: Readonly<Record<string, number>>, introHeight: number): RatingTierLayout[] {
  let top = editing ? introHeight + RATING_TIER_GAP : 0;
  const pitch = posterWidth / 0.7 + RATING_GRID_GAP;
  return tiers.map(({ score, count }) => {
    const rows = Math.ceil(count / Math.max(1, columns));
    const gridHeight = rows ? rows * pitch - RATING_GRID_GAP : editing ? 22 : 0;
    const gridTop = (editing ? 9 : 0) + (headers[score] ?? 26) + 8;
    const height = Math.max(editing && !count ? 78 : 0, gridTop + gridHeight + (editing ? 9 : 0));
    const layout = { score, top, height, gridTop, gridHeight, rows };
    top += height + RATING_TIER_GAP;
    return layout;
  });
}

/** Overscan also covers the quantized scroll report. Work is bounded by the viewport, not library size. */
export function ratingGridRange(rows: number, pitch: number, top: number, offset: number, viewportHeight: number) {
  const start = Math.min(rows, Math.max(0, Math.floor((offset - top) / pitch) - 3));
  const end = Math.min(rows, Math.max(start, Math.ceil((offset + viewportHeight - top) / pitch) + 3));
  return { start, end };
}

/** Prefer the tier under the finger, then the nearest edge in a gap, including empty drop targets. */
export function ratingTierAt(layouts: readonly RatingTierLayout[], screenTop: number, y: number): number | null {
  let nearest: number | null = null, distance = Infinity;
  for (const tier of layouts) {
    const top = screenTop + tier.top, bottom = top + tier.height;
    if (y >= top && y <= bottom) return tier.score;
    const next = Math.min(Math.abs(y - top), Math.abs(y - bottom));
    if (next < distance) { nearest = tier.score; distance = next; }
  }
  return nearest;
}
