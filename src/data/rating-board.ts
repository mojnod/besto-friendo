import type { Anime, MediaKind } from "./anime";
import { kindOf } from "./media-words";
import { displayScore, scoreScale, snapScore, type ScoreFormat } from "./score-format";

/**
 * The Rating Board: a member's titles in rows by score, best first, to re-rate by dragging posters to another row.
 * There is a row for every rating the member's format can hold, so a title dropped on a row takes exactly that rating:
 *
 *   3 Point Smiley     three rows, one per smiley
 *   5 Star             five rows, 5★ to 1★
 *   10 Point           ten rows, 10 to 1
 *   10 Point Decimal   91 rows, 10.0 to 1.0 in tenths
 *   100 Point          100 rows, 100 to 1
 *
 * Every row shows, even empty, so any rating can be reached (the screen draws empty rows as thin strips). A rating
 * outside the format's range (an old 0.5 on 10 Point Decimal) still gets its own row. A last "Not rated" row holds
 * the titles finished or started without a rating; dropping a title there clears its rating.
 */
export const UNRATED_TIER = 0;

export type RatingBoardTier = { score: number; label: string; items: Anime[] };

/** Titles that can sit on the board: rated ones, and unrated ones the member has started or finished. */
function onBoard(anime: Anime): boolean {
  if (anime.unreleased) return false;
  if (anime.score != null && anime.score > 0) return true;
  return anime.status === "completed" || anime.status === "dropped" || anime.status === "on_hold" || (anime.status === "watching" && anime.watched > 0);
}

/** Rows keyed in tenths, so 8.7 and 8.700000001 are one row. */
const keyOf = (score: number) => Math.round(score * 10);

/**
 * The board's rows for one kind (anime or manga). `pending` holds ratings being saved, shown at once: a title
 * dropped on a row moves there before AniList answers. Within a row: by title, then id.
 */
export function groupRatingBoard(library: readonly Anime[], kind: MediaKind, format: ScoreFormat, pending: ReadonlyMap<number, number | null> = new Map()): RatingBoardTier[] {
  const rows = new Map<number, { score: number; items: Anime[] }>();
  const { min, max, step } = scoreScale(format);
  for (let at = Math.round((max - min) / step); at >= 0; at -= 1) {
    const score = Number((min + at * step).toFixed(4));
    rows.set(keyOf(score), { score, items: [] });
  }
  const unrated: Anime[] = [];
  for (const original of library) {
    if (kindOf(original) !== kind) continue;
    const anime = pending.has(original.id) ? { ...original, score: pending.get(original.id) ?? null } : original;
    if (!onBoard(anime) && !pending.has(original.id)) continue;
    const score = snapScore(anime.score, format);
    if (score == null) { unrated.push(anime); continue; }
    const key = keyOf(score);
    if (!rows.has(key)) rows.set(key, { score, items: [] });
    rows.get(key)!.items.push(anime);
  }
  const byTitle = (a: Anime, b: Anime) => a.title.localeCompare(b.title) || a.id - b.id;
  const rated = [...rows.values()].sort((a, b) => b.score - a.score)
    .map(({ score, items }) => ({ score, label: displayScore(score, format), items: items.sort(byTitle) }));
  return [...rated, { score: UNRATED_TIER, label: "Not rated", items: unrated.sort(byTitle) }];
}

/** The next row up (-1) or down (+1) from a title's row, for screen readers' Move actions; null at either end. */
export function neighbourTier(tiers: readonly RatingBoardTier[], score: number, direction: -1 | 1): number | null {
  const index = tiers.findIndex((tier) => keyOf(tier.score) === keyOf(score));
  const next = tiers[index + direction];
  return index < 0 || !next ? null : next.score;
}

/**
 * The row under a point `y` down the list, given where each row starts (ascending, the first at 0): the last row that
 * starts at or above it. Clamped to the rows; -1 when there are none.
 */
export function ratingRowAt(y: number, starts: readonly number[]): number {
  if (!starts.length) return -1;
  let low = 0, high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= y) low = middle; else high = middle - 1;
  }
  return low;
}
