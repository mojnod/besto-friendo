import type { Anime } from "./anime";
import { displayScore, markLabel, scoreScale, snapScore, spokenScore, type ScoreFormat } from "./score-format";

/** One bar of the rating spread: every rating that snaps to one value of the member's format. */
export type SpreadColumn = {
  /** The value on the internal 0-10 scale (9.8, 8, 3.5...). */
  score: number;
  count: number;
  /** Under the bar, or null where the axis has no label: "8", "80", "4★" or a smiley. */
  mark: string | null;
  /** When the bar is tapped: "9.8", "98", "8", "4★" or a smiley. */
  name: string;
  /** For screen readers: "9.8 out of 10", "4 stars out of 5", "Liked". */
  spoken: string;
};

export type ScoreSpread = {
  format: ScoreFormat;
  columns: SpreadColumn[];
  /** More bars than fit with gaps and a label each (the decimal and 100-point systems): drawn as a histogram. */
  fine: boolean;
  /** Labels along the axis at whole numbers, with where each sits across the chart (0 to 1). */
  axis: { at: number; label: string }[];
  rated: number;
  /** Mean rating on the internal 0-10 scale. */
  average: number | null;
  /** The most given bar; a tie goes to the higher one. */
  peak: SpreadColumn | null;
  /** Where the average sits across the chart, from 0 (left edge) to 1 (right edge). */
  averageAt: number | null;
  /** The average as the format reads it: "81", "8.1", "4.1★" or a smiley. */
  averageLabel: string | null;
};

/** Above this many bars the chart is a histogram: thin bars, no gaps, labels only at whole numbers. */
const COARSE_LIMIT = 10;

/** The average in the format's own terms, one decimal finer than a single rating where that reads naturally. */
export function spreadAverageLabel(average: number, format: ScoreFormat): string {
  switch (format) {
    case "POINT_100": return String(Math.round(average * 10));
    case "POINT_10_DECIMAL":
    case "POINT_10": return average.toFixed(1);
    case "POINT_5": return `${(average / 2).toFixed(1)}★`;
    case "POINT_3": return displayScore(average, format);
  }
}

/** Every value a format can hold, low to high, on the internal scale: 91 tenths, 100 points, 10, 5 stars or 3 smileys. */
export function spreadValues(format: ScoreFormat): number[] {
  const { min, max, step } = scoreScale(format);
  const count = Math.round((max - min) / step) + 1;
  return Array.from({ length: count }, (_, index) => Number((min + index * step).toFixed(4)));
}

/** Which bar a rating falls in once snapped to the format, or null for no rating. */
export function spreadIndex(score: number | null | undefined, format: ScoreFormat): number | null {
  const snapped = snapScore(score, format);
  if (snapped == null) return null;
  const { min, step } = scoreScale(format);
  const count = spreadValues(format).length;
  return Math.max(0, Math.min(count - 1, Math.round((snapped - min) / step)));
}

/** Where a rating on the internal scale sits across a chart of `values` (ascending, evenly spaced), from 0 to 1. */
export function spreadPosition(score: number, values: number[]): number {
  const count = values.length;
  if (!count) return 0;
  const step = count > 1 ? values[1] - values[0] : 1;
  return Math.max(0, Math.min(1, ((score - values[0]) / step + 0.5) / count));
}

/**
 * A member's ratings counted per value of a rating system, each snapped to it first (an old 9.75 counts as 9.8 on
 * the decimal system): three smileys, five stars, ten points, 91 tenths or 100 points. Unrated titles are left out.
 */
export function scoreSpread(library: Anime[], format: ScoreFormat): ScoreSpread {
  const values = spreadValues(format);
  const counts = values.map(() => 0);
  let total = 0;
  let rated = 0;
  for (const anime of library) {
    const index = spreadIndex(anime.score, format);
    if (index == null) continue;
    counts[index] += 1;
    total += anime.score!;
    rated += 1;
  }
  const fine = values.length > COARSE_LIMIT;
  const whole = new Set(scoreScale(format).marks.map((mark) => Number(mark.toFixed(4))));
  const columns = values.map((score, index): SpreadColumn => ({
    score,
    count: counts[index],
    mark: !fine ? (format === "POINT_5" ? displayScore(score, format) : markLabel(score, format)) : whole.has(score) ? markLabel(score, format) : null,
    name: displayScore(score, format),
    spoken: spokenScore(score, format),
  }));
  const axis = columns.flatMap((column, index) => column.mark == null ? [] : [{ at: (index + 0.5) / columns.length, label: column.mark }]);
  const average = rated ? total / rated : null;
  const peak = rated ? columns.reduce((best, column) => column.count >= best.count ? column : best) : null;
  return {
    format,
    columns,
    fine,
    axis,
    rated,
    average,
    peak,
    averageAt: average == null ? null : spreadPosition(average, values),
    averageLabel: average == null ? null : spreadAverageLabel(average, format),
  };
}
