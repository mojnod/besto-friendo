/**
 * Where things sit on the title page's rating chart. The chart has one bar per quarter point from
 * 1 to 10 (37 bars), the same buckets `groupRatingHistogram` fills.
 */
export const RATING_BUCKET_COUNT = 37;

/** The bar a score belongs to, or null when there is no score or it is out of range. */
export function bucketIndexForScore(score: number | null | undefined): number | null {
  if (score == null || !Number.isFinite(score) || score < 1 || score > 10) return null;
  return Math.round((score - 1) * 4);
}

/**
 * The bar a score belongs to on a chart of `count` evenly spaced bars from 1 to 10: 37 is quarter points, 19 half
 * points. A score between two bars goes to the nearer one (8.25 on half points is the 8.5 bar, as the server bins it).
 */
export function bucketIndexForScoreIn(score: number | null | undefined, count: number): number | null {
  if (score == null || !Number.isFinite(score) || score < 1 || score > 10 || count < 2) return null;
  return Math.round(((score - 1) / 9) * (count - 1));
}

/** The bar under a touch at `x` on a chart `width` wide. A touch past either end counts as the end bar. */
export function bucketIndexAtX(x: number, width: number, count = RATING_BUCKET_COUNT): number | null {
  if (!(width > 0) || !Number.isFinite(x) || count <= 0) return null;
  return Math.max(0, Math.min(count - 1, Math.floor((x / width) * count)));
}

/** "8", "8.5" or "8.25": a bar's score without trailing zeros. */
export function formatBucketScore(score: number): string {
  return String(Number(score.toFixed(2)));
}

/** "14 ratings · 6%" for the bar being touched. */
export function bucketSummary(count: number, total: number, t: (key: string) => string = key => key): string {
  const share = total > 0 ? Math.round((count / total) * 100) : 0;
  const shareText = count > 0 && share === 0 ? "<1%" : `${share}%`;
  return `${count.toLocaleString("en-US")} ${t(count === 1 ? "rating" : "ratings")} · ${shareText}`;
}

/** A member's score for display: "8.0" and "8.5" keep one decimal, a quarter point shows as "8.25" instead of rounding to "8.3". */
export function formatScore(score: number): string {
  return score.toFixed(score % 0.5 ? 2 : 1);
}
