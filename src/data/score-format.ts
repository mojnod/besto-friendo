import { useSyncExternalStore } from "react";

/**
 * AniList's five rating systems, picked by each member on anilist.co (Settings > Lists > Scoring System) and read
 * from Viewer.mediaListOptions.scoreFormat. Besto Friendo follows that choice everywhere a member's own rating is
 * entered or shown, as anilist.co does: other members' scores are shown in the viewer's format too.
 *
 * Internally a rating stays on AniList's raw scale divided by ten (0-10, one decimal): exactly what the app reads
 * with score(format: POINT_10_DECIMAL), which is lossless because AniList keeps raw scores as whole numbers 0-100.
 * Taste maths (Besto Type, predictions, charts) keep working on that one scale whatever the member picked. What
 * changes per format is which values can be picked, how they snap and how they read:
 *
 *   POINT_100         1-100            raw = value              "85"
 *   POINT_10_DECIMAL  1.0-10.0 by 0.1  raw = value * 10         "8.5"
 *   POINT_10          1-10             raw = value * 10         "8"
 *   POINT_5           1-5 stars        raw = stars * 20         "4★"
 *   POINT_3           frown/neutral/smile, raw 35/60/85         "🙂"
 */
export type ScoreFormat = "POINT_100" | "POINT_10_DECIMAL" | "POINT_10" | "POINT_5" | "POINT_3";
export const SCORE_FORMATS: readonly ScoreFormat[] = ["POINT_100", "POINT_10_DECIMAL", "POINT_10", "POINT_5", "POINT_3"];
export const DEFAULT_SCORE_FORMAT: ScoreFormat = "POINT_10_DECIMAL";

export const SCORE_FORMAT_LABELS: Record<ScoreFormat, string> = {
  POINT_100: "100 Point (55/100)",
  POINT_10_DECIMAL: "10 Point Decimal (5.5/10)",
  POINT_10: "10 Point (5/10)",
  POINT_5: "5 Star (3/5)",
  POINT_3: "3 Point Smiley :)",
};

const SMILEYS = ["🙁", "😐", "🙂"] as const;
const SMILEY_WORDS = ["Disliked", "Neutral", "Liked"] as const;
const POINT_3_SCORES = [3.5, 6, 8.5] as const;

/** A rating system on the internal 0-10 scale: the slider's ends and step, its labelled marks, and how values read. */
export type ScoreScale = {
  format: ScoreFormat;
  min: number;
  max: number;
  step: number;
  /** Where the slider's labels go, on the internal scale. */
  marks: number[];
  /** Where a fresh slider starts. */
  initial: number;
  /** "/100", "/10", "/5" or "" (smileys), for "8.5/10"-style labels. */
  outOf: string;
};

const range = (from: number, to: number, by: number) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, index) => Number((from + index * by).toFixed(4)));

const SCALES: Record<ScoreFormat, ScoreScale> = {
  POINT_100: { format: "POINT_100", min: 0.1, max: 10, step: 0.1, marks: range(1, 10, 1), initial: 7, outOf: "/100" },
  POINT_10_DECIMAL: { format: "POINT_10_DECIMAL", min: 1, max: 10, step: 0.1, marks: range(1, 10, 1), initial: 7, outOf: "/10" },
  POINT_10: { format: "POINT_10", min: 1, max: 10, step: 1, marks: range(1, 10, 1), initial: 7, outOf: "/10" },
  POINT_5: { format: "POINT_5", min: 2, max: 10, step: 2, marks: range(2, 10, 2), initial: 6, outOf: "/5" },
  POINT_3: { format: "POINT_3", min: 3.5, max: 8.5, step: 2.5, marks: [...POINT_3_SCORES], initial: 6, outOf: "" },
};

export const isScoreFormat = (value: unknown): value is ScoreFormat => typeof value === "string" && (SCORE_FORMATS as readonly string[]).includes(value);

export function scoreScale(format: ScoreFormat = activeFormat): ScoreScale {
  return SCALES[format] ?? SCALES[DEFAULT_SCORE_FORMAT];
}

/** The nearest rating this format can hold, on the internal scale; null for no rating (0 or less). */
export function snapScore(score: number | null | undefined, format: ScoreFormat = activeFormat): number | null {
  if (score == null || !Number.isFinite(score) || score <= 0) return null;
  const value = Math.min(10, score);
  switch (format) {
    case "POINT_100":
    case "POINT_10_DECIMAL": return Math.max(0.1, Math.round(value * 10) / 10);
    case "POINT_10": return Math.max(1, Math.round(value));
    case "POINT_5": return Math.max(1, Math.min(5, Math.round(value / 2))) * 2;
    case "POINT_3": return POINT_3_SCORES[smileyIndex(value)];
  }
}

/** AniList's own reading of a raw score as a smiley: up to 35 frowns, up to 60 is neutral, above smiles. */
function smileyIndex(score: number): 0 | 1 | 2 {
  const raw = Math.round(score * 10);
  return raw <= 35 ? 0 : raw <= 60 ? 1 : 2;
}

/** The value a member sees and picks in their format: 85, 8.5, 9, 4 or 3 (the smile). */
export function scoreValue(score: number, format: ScoreFormat = activeFormat): number {
  switch (format) {
    case "POINT_100": return Math.round(score * 10);
    case "POINT_10_DECIMAL": return Math.round(score * 10) / 10;
    case "POINT_10": return Math.max(1, Math.round(score));
    case "POINT_5": return Math.max(1, Math.min(5, Math.round(score / 2)));
    case "POINT_3": return smileyIndex(score) + 1;
  }
}

/** A rating as the member's format writes it: "85", "8.5", "8", "4★" or a smiley. */
export function displayScore(score: number, format: ScoreFormat = activeFormat): string {
  if (format === "POINT_3") return SMILEYS[smileyIndex(score)];
  if (format === "POINT_5") return `${scoreValue(score, format)}★`;
  if (format === "POINT_10_DECIMAL") return scoreValue(score, format).toFixed(1);
  return String(scoreValue(score, format));
}

/** A rating for screen readers: "8.5 out of 10", "4 stars out of 5", "Liked". */
export function spokenScore(score: number, format: ScoreFormat = activeFormat): string {
  if (format === "POINT_3") return SMILEY_WORDS[smileyIndex(score)];
  if (format === "POINT_5") { const stars = scoreValue(score, format); return `${stars} ${stars === 1 ? "star" : "stars"} out of 5`; }
  return `${displayScore(score, format)} out of ${format === "POINT_100" ? 100 : 10}`;
}

/** A slider mark's label: "70", "7", "3★" or a smiley. */
export function markLabel(score: number, format: ScoreFormat = activeFormat): string {
  if (format === "POINT_10_DECIMAL") return String(scoreValue(score, "POINT_10"));
  return displayScore(score, format).replace("★", "");
}

/** The whole-number tiers a format's ratings fall into, best first, for the rating board (drag to re-rate). */
export function scoreTiers(format: ScoreFormat = activeFormat): number[] {
  switch (format) {
    case "POINT_3": return [...POINT_3_SCORES].reverse();
    case "POINT_5": return [10, 8, 6, 4, 2];
    default: return range(1, 10, 1).reverse();
  }
}

/** The tier a rating sits in on the rating board: its whole number (10-point scales) or its stars or smiley. */
export function tierOf(score: number, format: ScoreFormat = activeFormat): number {
  const snapped = snapScore(score, format) ?? 0;
  if (format === "POINT_3" || format === "POINT_5") return snapped;
  return Math.max(1, Math.min(10, Math.floor(snapped + 1e-9)));
}

/** Heading for a rating-board tier: "9", "90s", "4★" or a smiley. */
export function tierLabel(tier: number, format: ScoreFormat = activeFormat): string {
  if (format === "POINT_100") return tier === 10 ? "100" : `${tier * 10}s`;
  if (format === "POINT_10_DECIMAL") return tier === 10 ? "10" : `${tier}.0–${tier}.9`;
  return displayScore(tier, format);
}

/** The rating a title gets when dropped on a tier: the tier itself, keeping its decimal when it already sat there. */
export function scoreForTier(tier: number, previous: number | null, format: ScoreFormat = activeFormat): number {
  if (format === "POINT_3" || format === "POINT_5" || format === "POINT_10") return tier;
  if (previous != null && tierOf(previous, format) === tier) return snapScore(previous, format) ?? tier;
  return tier;
}

/** AniList's raw score (0-100, 0 is no score) for a rating on the internal scale, snapped to the format. */
export function scoreToRaw(score: number | null | undefined, format: ScoreFormat = activeFormat): number {
  const snapped = snapScore(score, format);
  return snapped == null ? 0 : Math.max(1, Math.min(100, Math.round(snapped * 10)));
}

// --- the signed-in member's format ----------------------------------------------------------------------------------

let activeFormat: ScoreFormat = DEFAULT_SCORE_FORMAT;
const listeners = new Set<() => void>();

/** Set by ../data/session.ts whenever the viewer is loaded or changes: the format the member picked on AniList. */
export function setActiveScoreFormat(format: ScoreFormat | null | undefined) {
  const next = isScoreFormat(format) ? format : DEFAULT_SCORE_FORMAT;
  if (next === activeFormat) return;
  activeFormat = next;
  for (const listener of [...listeners]) listener();
}

export const getActiveScoreFormat = () => activeFormat;

export function subscribeScoreFormat(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The signed-in member's rating system; screens redraw when it changes. */
export function useScoreFormat(): ScoreFormat {
  return useSyncExternalStore(subscribeScoreFormat, getActiveScoreFormat, getActiveScoreFormat);
}
