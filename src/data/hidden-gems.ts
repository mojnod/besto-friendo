import type { Anime } from "./anime";

/**
 * Hidden gems: titles a member rated highly that few people on AniList track. Each one is ranked by
 * score / log10(popularity), the member's own rating (internal 0-10 scale) over how many AniList members have it on a
 * list, so a 9 that 2,000 people know outranks a 10 that 400,000 do. Everything comes from the list already on the
 * phone: popularity is part of every title AniList sends.
 */

/** Never count a rating under this as "liked", however low the member's average is. */
export const GEM_MIN_SCORE = 7;
/** Never ask for more than this, however generous the member's average is. */
export const GEM_MAX_SCORE = 9;
/** More AniList members than this and a title is not hidden. */
export const GEM_MAX_POPULARITY = 50_000;
/** Fewer gems than this and the section is left out. */
export const GEM_MIN_COUNT = 3;
export const GEM_LIMIT = 10;

export type HiddenGem = { anime: Anime; score: number; popularity: number; rank: number };

/** The mean rating of the rated titles, on the internal scale; null with none. */
export function averageRating(titles: Anime[]): number | null {
  const scores = titles.flatMap((anime) => anime.score != null && anime.score > 0 ? [anime.score] : []);
  return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
}

/**
 * The rating a gem needs: at least the member's own average, kept between 7 and 9, then raised to the first value of
 * their rating system (`steps`, low to high) at or above it, so "rated 8 or higher" means what it says on every scale.
 */
export function gemThreshold(average: number | null, steps?: readonly number[]): number {
  const raw = Math.min(GEM_MAX_SCORE, Math.max(GEM_MIN_SCORE, average ?? GEM_MIN_SCORE));
  return steps?.find((step) => step >= raw - 1e-9) ?? raw;
}

/** score / log10(popularity), with popularity floored at 10 so a barely-tracked title does not divide by ~0. */
export function gemRank(score: number, popularity: number): number {
  return score / Math.log10(Math.max(10, popularity));
}

const popularityOf = (anime: Anime) => anime.popularity ?? anime.members ?? 0;

/**
 * The member's best gems among `titles`, best first: rated (once snapped to their rating system) at or above
 * `gemThreshold` of `average` (by default the average of `titles`), and tracked by 1 to GEM_MAX_POPULARITY members.
 * Empty when there are fewer than `minCount`, so the section can hide itself.
 */
export function hiddenGems(titles: Anime[], { average = averageRating(titles), steps, snap = (score: number) => score, minCount = GEM_MIN_COUNT, limit = GEM_LIMIT }: { average?: number | null; steps?: readonly number[]; snap?: (score: number) => number | null; minCount?: number; limit?: number } = {}): { threshold: number; gems: HiddenGem[] } {
  const threshold = gemThreshold(average, steps);
  const gems: HiddenGem[] = [];
  for (const anime of titles) {
    if (anime.score == null || anime.score <= 0) continue;
    const popularity = popularityOf(anime);
    if (popularity <= 0 || popularity > GEM_MAX_POPULARITY || (snap(anime.score) ?? 0) < threshold - 1e-9) continue;
    gems.push({ anime, score: anime.score, popularity, rank: gemRank(anime.score, popularity) });
  }
  gems.sort((a, b) => b.rank - a.rank || b.score - a.score || a.popularity - b.popularity || a.anime.id - b.anime.id);
  return { threshold, gems: gems.length >= Math.max(1, minCount) ? gems.slice(0, limit) : [] };
}
