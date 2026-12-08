import type { Anime, MediaKind } from "./anime";
import { gql } from "./anilist/client";
import { MEDIA_CARD, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";

/**
 * Browse: AniList's own media search with its filters, the way anilist.co/search works. Every filter is sent to
 * AniList, so results cover the whole catalogue, not just what the app has seen.
 */
export type BrowseFilters = {
  kind: MediaKind;
  search: string;
  sort: BrowseSort;
  format: string;
  genre: string;
  tag: string;
  year: string;
  season: string;
  status: string;
  country: string;
  source: string;
};

export const BROWSE_SORTS = ["Popularity", "Score", "Trending", "Favourites", "Newest", "Oldest", "Title"] as const;
export type BrowseSort = typeof BROWSE_SORTS[number];
const SORT_VALUES: Record<BrowseSort, string[]> = {
  Popularity: ["POPULARITY_DESC"], Score: ["SCORE_DESC"], Trending: ["TRENDING_DESC", "POPULARITY_DESC"], Favourites: ["FAVOURITES_DESC"],
  Newest: ["START_DATE_DESC"], Oldest: ["START_DATE"], Title: ["TITLE_ROMAJI"],
};

export const ANY = "Any";
export const ANIME_FORMATS: Record<string, string> = { TV: "TV", "TV Short": "TV_SHORT", Movie: "MOVIE", Special: "SPECIAL", OVA: "OVA", ONA: "ONA", Music: "MUSIC" };
export const MANGA_FORMATS: Record<string, string> = { Manga: "MANGA", "Light Novel": "NOVEL", "One Shot": "ONE_SHOT" };
export const SEASONS: Record<string, string> = { Winter: "WINTER", Spring: "SPRING", Summer: "SUMMER", Fall: "FALL" };
export const STATUSES: Record<MediaKind, Record<string, string>> = {
  anime: { Airing: "RELEASING", Finished: "FINISHED", "Not Yet Aired": "NOT_YET_RELEASED", Cancelled: "CANCELLED", Hiatus: "HIATUS" },
  manga: { Releasing: "RELEASING", Finished: "FINISHED", "Not Yet Released": "NOT_YET_RELEASED", Cancelled: "CANCELLED", Hiatus: "HIATUS" },
};
export const COUNTRIES: Record<string, string> = { Japan: "JP", "South Korea": "KR", China: "CN", Taiwan: "TW" };
export const SOURCES: Record<string, string> = {
  Original: "ORIGINAL", Manga: "MANGA", "Light Novel": "LIGHT_NOVEL", "Web Novel": "WEB_NOVEL", Novel: "NOVEL", "Visual Novel": "VISUAL_NOVEL",
  "Video Game": "VIDEO_GAME", Doujinshi: "DOUJINSHI", Anime: "ANIME", Comic: "COMIC", "Live Action": "LIVE_ACTION", "Picture Book": "PICTURE_BOOK", Other: "OTHER",
};

export function browseYears(now = new Date()): string[] {
  const last = now.getFullYear() + 1;
  return Array.from({ length: last - 1940 + 1 }, (_, index) => String(last - index));
}

export function defaultBrowseFilters(kind: MediaKind = "anime"): BrowseFilters {
  return { kind, search: "", sort: "Popularity", format: ANY, genre: ANY, tag: ANY, year: ANY, season: ANY, status: ANY, country: ANY, source: ANY };
}

/** How many filters differ from the defaults, for the Reset button. */
export function activeFilterCount(filters: BrowseFilters): number {
  return (["format", "genre", "tag", "year", "season", "status", "country", "source"] as const).filter((key) => filters[key] !== ANY).length
    + (filters.sort !== "Popularity" ? 1 : 0);
}

/** The variables AniList's media search takes for these filters. Unset filters are left out entirely. */
export function browseVariables(filters: BrowseFilters, page: number): Record<string, unknown> {
  const pick = <T,>(table: Record<string, T>, value: string) => value !== ANY ? table[value] : undefined;
  const formats = filters.kind === "manga" ? MANGA_FORMATS : ANIME_FORMATS;
  const search = filters.search.trim();
  const variables: Record<string, unknown> = {
    page, type: filters.kind === "manga" ? "MANGA" : "ANIME",
    // A typed search ranks by match first, as AniList does; the chosen sort breaks ties.
    sort: search ? ["SEARCH_MATCH", ...SORT_VALUES[filters.sort]] : SORT_VALUES[filters.sort],
    search: search || undefined,
    format: pick(formats, filters.format),
    genre: filters.genre !== ANY ? filters.genre : undefined,
    tag: filters.tag !== ANY ? filters.tag : undefined,
    seasonYear: filters.kind === "anime" && filters.year !== ANY && filters.season !== ANY ? Number(filters.year) : undefined,
    // A year without a season (and every manga) filters on the start date's year.
    startDate_greater: filters.year !== ANY && (filters.kind === "manga" || filters.season === ANY) ? Number(`${filters.year}0000`) : undefined,
    startDate_lesser: filters.year !== ANY && (filters.kind === "manga" || filters.season === ANY) ? Number(`${Number(filters.year) + 1}0000`) : undefined,
    season: filters.kind === "anime" ? pick(SEASONS, filters.season) : undefined,
    status: pick(STATUSES[filters.kind], filters.status),
    countryOfOrigin: pick(COUNTRIES, filters.country),
    source: pick(SOURCES, filters.source),
  };
  // Score and title sorts put unrated and odd entries first without this.
  if (filters.sort === "Score") variables.averageScore_greater = 1;
  for (const key of Object.keys(variables)) if (variables[key] === undefined) delete variables[key];
  return variables;
}

const PER_PAGE = 30;
const BROWSE_QUERY = `query ($page: Int, $type: MediaType, $sort: [MediaSort], $search: String, $format: MediaFormat, $genre: String, $tag: String,
  $seasonYear: Int, $season: MediaSeason, $startDate_greater: FuzzyDateInt, $startDate_lesser: FuzzyDateInt, $status: MediaStatus,
  $countryOfOrigin: CountryCode, $source: MediaSource, $averageScore_greater: Int) {
  Page(page: $page, perPage: ${PER_PAGE}) { pageInfo { hasNextPage }
    media(type: $type, sort: $sort, search: $search, format: $format, genre: $genre, tag: $tag, seasonYear: $seasonYear, season: $season,
      startDate_greater: $startDate_greater, startDate_lesser: $startDate_lesser, status: $status, countryOfOrigin: $countryOfOrigin,
      source: $source, averageScore_greater: $averageScore_greater, isAdult: false) { ${MEDIA_CARD} }
  }
}`;

export async function browseTitles(filters: BrowseFilters, page = 1, signal?: AbortSignal): Promise<{ items: Anime[]; hasMore: boolean }> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: (MediaRow | null)[] } }>(BROWSE_QUERY, browseVariables(filters, page), { signal, cacheMs: 10 * 60_000 });
  return { items: rememberMedia(data.Page.media.filter((row): row is MediaRow => Boolean(row))), hasMore: data.Page.pageInfo.hasNextPage };
}

let vocabulary: Promise<{ genres: string[]; tags: string[] }> | null = null;
/** AniList's genres and (non-adult) tags, asked for once per launch. */
export function loadBrowseVocabulary(): Promise<{ genres: string[]; tags: string[] }> {
  vocabulary ??= gql<{ GenreCollection: (string | null)[]; MediaTagCollection: ({ name: string; isAdult: boolean | null } | null)[] }>(
    "query { GenreCollection MediaTagCollection { name isAdult } }", {}, { cacheMs: 24 * 60 * 60_000 },
  ).then((data) => ({
    genres: data.GenreCollection.filter((genre): genre is string => Boolean(genre) && genre !== "Hentai"),
    tags: data.MediaTagCollection.flatMap((tag) => tag && !tag.isAdult ? [tag.name] : []).sort((a, b) => a.localeCompare(b)),
  })).catch((cause) => { vocabulary = null; throw cause; });
  return vocabulary;
}
