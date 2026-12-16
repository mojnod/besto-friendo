/** Geometry and wording for the profile's day grids (Anime Days and Recent Activity): seven rows, a column per week. */

export const HEAT_ROWS = 7;

/** AniList keeps about six months of daily activity, so a grid covers that and no more: older days are unknown, not empty. */
export const ACTIVITY_WEEKS = 26;

/** One square's size when `columns` columns share `width` with `gap` between them. */
export function heatCellSize(width: number, columns: number, gap: number): number {
  if (!(width > 0) || columns <= 0) return 0;
  return (width - gap * (columns - 1)) / columns;
}

/**
 * The square under a touch at (x, y), as `column * 7 + row`, or null when there is no grid yet. A touch in the gap
 * between squares, or just past an edge, counts as the nearest square so a tap never feels like it missed.
 */
export function heatCellAt(x: number, y: number, width: number, columns: number, gap: number): number | null {
  const size = heatCellSize(width, columns, gap);
  if (!(size > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const pitch = size + gap;
  const column = Math.max(0, Math.min(columns - 1, Math.floor(x / pitch)));
  const row = Math.max(0, Math.min(HEAT_ROWS - 1, Math.floor(y / pitch)));
  return column * HEAT_ROWS + row;
}

/** "Sat, Mar 2" for a day key (YYYY-MM-DD), read as that calendar day wherever the phone is. */
export function heatDayLabel(key: string, locale?: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
}

/** What the readout says for one day: "Sat, Mar 2 · 12 points". Nothing counted reads as "No activity". */
export function heatReadout(label: string, amount: number, unit: string): string {
  if (!(amount > 0)) return `${label} · No activity`;
  return `${label} · ${amount.toLocaleString("en-US")} ${amount === 1 ? unit : `${unit}s`}`;
}

/** How strongly a day is shaded, from 0 (nothing) to 3, for the points AniList counted that day. */
export const heatLevel = (amount: number): 0 | 1 | 2 | 3 => amount <= 0 ? 0 : amount < 3 ? 1 : amount < 8 ? 2 : 3;

/** The accent's opacity at each shade level (level 0 uses the empty-day colour instead). */
export const HEAT_LEVEL_ALPHA = [0, 0.4, 0.67, 1] as const;
