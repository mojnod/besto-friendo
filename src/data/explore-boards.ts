import { gql } from "./anilist/client";
import { MEDIA_TASTE, fuzzyToIso, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import type { Anime, MediaKind } from "./anime";
import { currentAnimeSeason } from "./home-feed";
import { createKeyedCache, type KeyedCache } from "./keyed-cache";

/** A title in Home's Charts and Seasonal lists. */
export type ChartAnime = Anime & {
  /** How many AniList members have it on their list (AniList "popularity"). */
  ratingCount: number;
  members: number;
  format: string;
  startDate: string | null;
  franchiseSeasonCount?: number;
  watchers?: number;
};

export type ChartSort = "Top rated" | "Popular" | "Trending";
const SORTS: Record<ChartSort, string> = { "Top rated": "SCORE_DESC", Popular: "POPULARITY_DESC", Trending: "TRENDING_DESC" };

export function toChartAnime(anime: Anime, row?: MediaRow): ChartAnime {
  return {
    ...anime,
    ratingCount: anime.popularity ?? 0,
    members: anime.popularity ?? 0,
    format: anime.type ?? (anime.kind === "manga" ? "Manga" : "Show"),
    startDate: row ? fuzzyToIso(row.startDate ?? null) : null,
  };
}

const CHART_PAGE_FIELDS = `media(type: $type, sort: $sort, isAdult: false, genre: $genre, seasonYear: $year, format_in: $format, status_not: NOT_YET_RELEASED) { ${MEDIA_TASTE} }`;
const CHART_QUERY = `query ($type: MediaType, $sort: [MediaSort], $genre: String, $year: Int, $format: [MediaFormat]) {
  p1: Page(page: 1, perPage: 50) { ${CHART_PAGE_FIELDS} }
  p2: Page(page: 2, perPage: 50) { ${CHART_PAGE_FIELDS} }
}`;

export type ChartQuery = { kind?: MediaKind; sort?: ChartSort; genre?: string | null; year?: number | null; formats?: string[] | null };

const CHART_FRESH_MS = 2 * 60 * 60_000;
let chartsCache: KeyedCache<ChartAnime[]> | null = null;
function getChartsCache() {
  return (chartsCache ??= createKeyedCache<ChartAnime[]>({
    name: "explore-charts",
    version: 1,
    ttlMs: CHART_FRESH_MS,
    maxEntries: 20,
    persist: true,
  }));
}

async function downloadChartAnime(query: ChartQuery, force: boolean): Promise<ChartAnime[]> {
  const variables = {
    type: query.kind === "manga" ? "MANGA" : "ANIME",
    sort: [SORTS[query.sort ?? "Top rated"]],
    genre: query.genre || undefined,
    year: query.year || undefined,
    format: query.formats?.length ? query.formats : undefined,
  };
  const data = await gql<{ p1?: { media: MediaRow[] } | null; p2?: { media: MediaRow[] } | null }>(
    CHART_QUERY,
    variables,
    { auth: false, cacheMs: force ? 0 : undefined, cacheTags: [] },
  );
  const rows = [...(data.p1?.media ?? []), ...(data.p2?.media ?? [])];
  const titles = rememberMedia(rows);
  return titles.map((anime, index) => toChartAnime(anime, rows[index])).filter((anime) => anime.cover);
}

/** AniList's chart for a sort and filters: the top 100 titles. */
export async function fetchChartAnime(query: ChartQuery = {}, force = false): Promise<ChartAnime[]> {
  const key = JSON.stringify([query.kind ?? "anime", query.sort ?? "Top rated", query.genre ?? null, query.year ?? null, query.formats?.length ? query.formats : null]);
  const cache = getChartsCache();
  const saved = await cache.read(key).catch(() => null);
  if (!force && saved && cache.isFresh(saved)) {
    rememberMedia(saved.value);
    return saved.value;
  }
  try {
    if (!force) return await cache.load(key, () => downloadChartAnime(query, false));
    const startedAt = Date.now();
    const items = await downloadChartAnime(query, true);
    cache.write(key, items, startedAt);
    return items;
  } catch (cause) {
    if (!force && saved) {
      rememberMedia(saved.value);
      return saved.value;
    }
    throw cause;
  }
}

export function currentUpcomingSeasons(date = new Date(), upcomingCount = 4) {
  const now = currentAnimeSeason(date);
  const order = ["Winter", "Spring", "Summer", "Fall"] as const;
  const index = order.indexOf(now.season);
  return Array.from({ length: Math.max(0, upcomingCount) + 1 }, (_, offset) => {
    const seasonIndex = index + offset;
    return { season: order[seasonIndex % 4], year: now.year + Math.floor(seasonIndex / 4) };
  });
}

export function previousSeason(date = new Date()) {
  const now = currentAnimeSeason(date);
  const order = ["Winter", "Spring", "Summer", "Fall"] as const;
  const index = order.indexOf(now.season);
  return { season: order[(index + 3) % 4], year: index === 0 ? now.year - 1 : now.year };
}

export function sortSeasonsNewestFirst<T extends { season: Anime["season"]; year: number }>(seasons: T[]): T[] {
  const order = { Winter: 0, Spring: 1, Summer: 2, Fall: 3 };
  return [...seasons].sort((a, b) => b.year - a.year || order[b.season] - order[a.season]);
}
