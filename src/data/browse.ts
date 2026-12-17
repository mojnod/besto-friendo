import type { Anime, MediaKind } from "./anime";
import { gql } from "./anilist/client";
import { MEDIA_CARD, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { readDeviceCache, writeDeviceCache } from "./device-cache";
import { abortError, createKeyedCache, type KeyedCache } from "./keyed-cache";

/**
 * Browse: AniList's own media search with its filters, the way anilist.co/search works. Catalogue filters are sent to
 * AniList. Personal filters and gem ranking run on the loaded pages.
 */
export type BrowseFilters = {
  kind: MediaKind;
  search: string;
  sort: BrowseSort;
  list: string;
  sequels: string;
  format: string;
  genre: string;
  tag: string;
  year: string;
  season: string;
  status: string;
  country: string;
  source: string;
};

export const BROWSE_SORTS = ["Popularity", "Score", "Hidden Gems", "Trending", "Favourites", "Newest", "Oldest", "Title"] as const;
export type BrowseSort = typeof BROWSE_SORTS[number];
const SORT_VALUES: Record<BrowseSort, string[]> = {
  "Hidden Gems": ["SCORE_DESC"], Popularity: ["POPULARITY_DESC"], Score: ["SCORE_DESC"], Trending: ["TRENDING_DESC", "POPULARITY_DESC"], Favourites: ["FAVOURITES_DESC"],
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
  return { kind, search: "", sort: "Popularity", list: ANY, sequels: ANY, format: ANY, genre: ANY, tag: ANY, year: ANY, season: ANY, status: ANY, country: ANY, source: ANY };
}

/** How many filters differ from the defaults, for the Reset button. */
export function activeFilterCount(filters: BrowseFilters): number {
  return (["list", "sequels", "format", "genre", "tag", "year", "season", "status", "country", "source"] as const).filter((key) => filters[key] !== ANY).length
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
  if (filters.sort === "Hidden Gems") {
    variables.averageScore_greater = 69;
    variables.popularity_lesser = 50001;
  }
  for (const key of Object.keys(variables)) if (variables[key] === undefined) delete variables[key];
  return variables;
}

type RelatedRow = MediaRow & { relations?: { edges?: ({ relationType: string; node?: { id: number } } | null)[] } };
export type BrowseItem = Anime & { prequels?: number[] };
const PER_PAGE = 30;
const BROWSE_QUERY = `query ($page: Int, $type: MediaType, $sort: [MediaSort], $search: String, $format: MediaFormat, $genre: String, $tag: String,
  $seasonYear: Int, $season: MediaSeason, $startDate_greater: FuzzyDateInt, $startDate_lesser: FuzzyDateInt, $status: MediaStatus,
  $countryOfOrigin: CountryCode, $source: MediaSource, $averageScore_greater: Int, $popularity_lesser: Int, $prequels: Boolean!) {
  Page(page: $page, perPage: ${PER_PAGE}) { pageInfo { hasNextPage }
    media(type: $type, sort: $sort, search: $search, format: $format, genre: $genre, tag: $tag, seasonYear: $seasonYear, season: $season,
      startDate_greater: $startDate_greater, startDate_lesser: $startDate_lesser, status: $status, countryOfOrigin: $countryOfOrigin,
      source: $source, averageScore_greater: $averageScore_greater, popularity_lesser: $popularity_lesser, isAdult: false) { ${MEDIA_CARD}
        relations @include(if: $prequels) { edges { relationType node { id } } }
      }
  }
}`;

const BROWSE_FRESH_MS = 15 * 60_000;
let browsePagesCache: KeyedCache<{ items: Anime[]; hasMore: boolean }> | null = null;
function getBrowsePagesCache() {
  return (browsePagesCache ??= createKeyedCache<{ items: Anime[]; hasMore: boolean }>({
    name: "browse-titles",
    version: 1,
    ttlMs: BROWSE_FRESH_MS,
    maxEntries: 12,
    persist: true,
  }));
}

/** One page of results. `force` (pull to refresh) asks AniList again even when the saved page is fresh. */
export async function browseTitles(filters: BrowseFilters, page = 1, signal?: AbortSignal, force = false): Promise<{ items: Anime[]; hasMore: boolean }> {
  if (signal?.aborted) throw abortError();
  const variables = { ...browseVariables(filters, page), prequels: filters.sequels !== ANY };
  const key = JSON.stringify(variables);
  const cache = getBrowsePagesCache();
  const saved = await cache.read(key).catch(() => null);
  if (signal?.aborted) throw abortError();
  if (!force && saved && cache.isFresh(saved)) {
    rememberMedia(saved.value.items);
    return saved.value;
  }
  try {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: (MediaRow | null)[] } }>(
      BROWSE_QUERY,
      variables,
      { signal, auth: false, cacheMs: force ? 0 : BROWSE_FRESH_MS, cacheTags: [] },
    );
    if (signal?.aborted) throw abortError();
    const rows = data.Page.media.filter((row): row is RelatedRow => Boolean(row));
    const items: BrowseItem[] = rememberMedia(rows);
    if (variables.prequels) {
      for (const [i, row] of rows.entries()) {
        const edges = row.relations?.edges ?? [];
        items[i] = { ...items[i], prequels: edges.flatMap(edge => edge?.relationType === "PREQUEL" && edge.node ? [edge.node.id] : []) };
      }
    }
    const result = { items, hasMore: data.Page.pageInfo.hasNextPage };
    cache.write(key, result);
    return result;
  } catch (cause) {
    if (signal?.aborted || !saved) throw cause;
    rememberMedia(saved.value.items);
    return saved.value;
  }
}

const VOCAB_KEY = "browse-vocab:v1";
const VOCAB_FRESH_MS = 14 * 24 * 60 * 60_000;
let vocabulary: Promise<{ genres: string[]; tags: string[] }> | null = null;
/** AniList's genres and (non-adult) tags, kept on the device for two weeks. */
export function loadBrowseVocabulary(): Promise<{ genres: string[]; tags: string[] }> {
  vocabulary ??= (async () => {
    const saved = await readDeviceCache<{ at: number; genres: string[]; tags: string[] }>(VOCAB_KEY).catch(() => null);
    if (saved && Array.isArray(saved.genres) && Array.isArray(saved.tags) && Date.now() - saved.at < VOCAB_FRESH_MS) {
      return { genres: saved.genres, tags: saved.tags };
    }
    try {
      const data = await gql<{ GenreCollection: (string | null)[]; MediaTagCollection: ({ name: string; isAdult: boolean | null } | null)[] }>(
        "query { GenreCollection MediaTagCollection { name isAdult } }",
        {},
        { auth: false, cacheMs: 24 * 60 * 60_000, cacheTags: [] },
      );
      const result = {
        genres: data.GenreCollection.filter((genre): genre is string => Boolean(genre) && genre !== "Hentai"),
        tags: data.MediaTagCollection.flatMap((tag) => tag && !tag.isAdult ? [tag.name] : []).sort((a, b) => a.localeCompare(b)),
      };
      writeDeviceCache(VOCAB_KEY, { at: Date.now(), ...result });
      return result;
    } catch (cause) {
      if (saved && Array.isArray(saved.genres) && Array.isArray(saved.tags)) {
        return { genres: saved.genres, tags: saved.tags };
      }
      vocabulary = null;
      throw cause;
    }
  })();
  return vocabulary;
}
