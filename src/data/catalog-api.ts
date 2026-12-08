import { type Anime } from "./anime";
import { gql } from "./anilist/client";
import { MEDIA_TASTE, mediaToAnime, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { sharedCatalog, type CatalogDownload } from "./catalog-cache";

/**
 * The starter catalog: AniList's most popular anime, for screens that need a pool of well-known titles without
 * a search term (onboarding picks, quick rate, "popular" rails, fallbacks for recommendations). It is kept on the
 * phone and downloaded again at most once an hour (catalog-cache.ts). Searching goes to AniList directly
 * (anilist/search.ts), so nothing needs the whole database here.
 */
export const CATALOG_SIZE = 150;
export const CATALOG_TIMEOUT_MS = 20_000;

const POPULAR_QUERY = `query ($page: Int) { Page(page: $page, perPage: 50) { media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { ${MEDIA_TASTE} } } }`;

/** One download of the catalog: the first CATALOG_SIZE titles by popularity. */
export async function downloadCatalogRows(_known: { etag: string | null } | null = null, signal?: AbortSignal): Promise<CatalogDownload<Anime>> {
  const pages = await Promise.all(Array.from({ length: Math.ceil(CATALOG_SIZE / 50) }, (_, index) =>
    gql<{ Page: { media: MediaRow[] } }>(POPULAR_QUERY, { page: index + 1 }, { signal, auth: false })));
  const rows = pages.flatMap((page) => page.Page.media).map(mediaToAnime);
  if (!rows.length) throw new Error("AniList returned no titles.");
  return { rows, etag: null };
}

/** The catalog, shared by every screen that needs it (from memory, the phone, or AniList once however many ask). */
export async function fetchCatalogRows(signal?: AbortSignal, force = false): Promise<Anime[]> {
  const rows = await sharedCatalog<Anime>((known) => downloadCatalogRows(known, signal), signal, Date.now, force);
  rememberMedia(rows);
  return rows;
}

export async function fetchPublicCatalog(signal?: AbortSignal): Promise<Anime[]> {
  return (await fetchCatalogRows(signal)).filter((anime) => !anime.unreleased && anime.cover);
}

type StatsRow = { avg?: number; count?: number };

/**
 * AniList's score for each catalog title, by id: `avg` on 0-10 and `count` as popularity. Kept for screens that
 * used to read site-wide averages; every title already carries its AniList score as `community`.
 */
export async function fetchPublicStats(signal?: AbortSignal, _force = false): Promise<Record<string, StatsRow>> {
  try {
    const rows = await fetchCatalogRows(signal);
    return Object.fromEntries(rows.map((anime) => [String(anime.id), { avg: anime.community, count: anime.popularity ?? 0 }]));
  } catch {
    return {};
  }
}
