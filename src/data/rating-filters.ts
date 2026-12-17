import type { Anime } from "./anime";

/**
 * Filters for the Analytics rating chart, like Search's chip row but over the member's own list already on the phone:
 * no request is made. Each filter is one value or `ANY_RATING_FILTER`; a title passes when it matches every filter set.
 */
export const ANY_RATING_FILTER = "Any";
export const RATING_FILTER_KEYS = ["format", "genre", "year", "decade", "status", "country"] as const;
export type RatingFilterKey = typeof RATING_FILTER_KEYS[number];
export type RatingFilters = Record<RatingFilterKey, string>;

export const NO_RATING_FILTERS: RatingFilters = { format: ANY_RATING_FILTER, genre: ANY_RATING_FILTER, year: ANY_RATING_FILTER, decade: ANY_RATING_FILTER, status: ANY_RATING_FILTER, country: ANY_RATING_FILTER };

/** List statuses in the order the chart's legend gives them. */
const STATUS_ORDER = ["watching", "completed", "on_hold", "dropped", "planned"] as const;

/** "2010s" for 2014; null without a year. */
export function decadeOf(year: number | null | undefined): string | null {
  return year && Number.isFinite(year) ? `${Math.floor(year / 10) * 10}s` : null;
}

/** The values a title has for each filter (a title has many genres, one of everything else). */
function valuesOf(anime: Anime, key: RatingFilterKey): string[] {
  switch (key) {
    case "format": return anime.type ? [anime.type] : [];
    case "genre": return anime.genres ?? [];
    case "year": return anime.year ? [String(anime.year)] : [];
    case "decade": { const decade = decadeOf(anime.year); return decade ? [decade] : []; }
    case "status": return anime.status ? [anime.status] : [];
    case "country": return anime.countryOfOrigin ? [anime.countryOfOrigin] : [];
  }
}

export function matchesRatingFilters(anime: Anime, filters: RatingFilters): boolean {
  return RATING_FILTER_KEYS.every((key) => filters[key] === ANY_RATING_FILTER || valuesOf(anime, key).includes(filters[key]));
}

export function filterRatingTitles(titles: Anime[], filters: RatingFilters): Anime[] {
  return activeRatingFilterCount(filters) ? titles.filter((anime) => matchesRatingFilters(anime, filters)) : titles;
}

/** How many filters are set, for the Reset chip. */
export function activeRatingFilterCount(filters: RatingFilters): number {
  return RATING_FILTER_KEYS.filter((key) => filters[key] !== ANY_RATING_FILTER).length;
}

/**
 * The choices each filter offers: only values the member's rated titles actually have, so no choice empties the chart.
 * Formats and countries run most common first, genres A to Z, decades newest first, statuses in the legend's order.
 */
export function ratingFilterOptions(titles: Anime[]): Record<RatingFilterKey, string[]> {
  const rated = titles.filter((anime) => anime.score != null);
  const counted = (key: RatingFilterKey) => {
    const counts = new Map<string, number>();
    for (const anime of rated) for (const value of new Set(valuesOf(anime, key))) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts;
  };
  const byCount = (key: RatingFilterKey) => [...counted(key)].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => value);
  const statuses = counted("status");
  return {
    format: byCount("format"),
    genre: [...counted("genre").keys()].sort((a, b) => a.localeCompare(b)),
    year: [...counted("year").keys()].sort((a,b) => Number(b)-Number(a)),
    decade: [...counted("decade").keys()].sort((a, b) => b.localeCompare(a)),
    status: STATUS_ORDER.filter((status) => statuses.has(status)),
    country: byCount("country"),
  };
}

/** AniList's country codes, as words; anything else stays a code. */
export const COUNTRY_NAMES: Record<string, string> = { JP: "Japan", KR: "South Korea", CN: "China", TW: "Taiwan" };
