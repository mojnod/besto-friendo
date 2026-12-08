import { gql } from "./anilist/client";
import { MEDIA_TASTE, fuzzyToIso, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import type { Anime, MediaKind } from "./anime";
import { currentAnimeSeason } from "./home-feed";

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

const CHART_QUERY = `query ($type: MediaType, $sort: [MediaSort], $page: Int, $genre: String, $year: Int, $format: [MediaFormat]) {
  Page(page: $page, perPage: 50) { pageInfo { hasNextPage }
    media(type: $type, sort: $sort, isAdult: false, genre: $genre, seasonYear: $year, format_in: $format, status_not: NOT_YET_RELEASED) { ${MEDIA_TASTE} }
  }
}`;

export type ChartQuery = { kind?: MediaKind; sort?: ChartSort; genre?: string | null; year?: number | null; formats?: string[] | null };

const cache = new Map<string, { items: ChartAnime[]; at: number }>();
const CHART_FRESH_MS = 15 * 60_000;

/** AniList's chart for a sort and filters: the top 100 titles. */
export async function fetchChartAnime(query: ChartQuery = {}, force = false): Promise<ChartAnime[]> {
  const key = JSON.stringify(query);
  const held = cache.get(key);
  if (!force && held && Date.now() - held.at < CHART_FRESH_MS) return held.items;
  const variables = {
    type: query.kind === "manga" ? "MANGA" : "ANIME",
    sort: [SORTS[query.sort ?? "Top rated"]],
    genre: query.genre || undefined,
    year: query.year || undefined,
    format: query.formats?.length ? query.formats : undefined,
  };
  const pages = await Promise.all([1, 2].map((page) => gql<{ Page: { media: MediaRow[] } }>(CHART_QUERY, { ...variables, page })));
  const rows = pages.flatMap((page) => page.Page.media);
  const titles = rememberMedia(rows);
  const items = titles.map((anime, index) => toChartAnime(anime, rows[index])).filter((anime) => anime.cover);
  cache.set(key, { items, at: Date.now() });
  return items;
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
