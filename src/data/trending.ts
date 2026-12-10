import { type Anime } from "./anime";
import { gql } from "./anilist/client";
import { MEDIA_CARD, mediaToAnime, preferredTitle, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { createKeyedCache } from "./keyed-cache";

export type TrendingReview = {
  kind: "review"; key: string; id: string; userId: string; malId: number; anime: string; cover: string | null;
  summary: string; createdAt: string; score: number | null; likeCount: number; username: string; avatarUrl: string | null; spoilerFree: boolean;
};
export type TrendingPost = TrendingReview;
export type Trending = { anime: Anime[]; manga: Anime[]; reviews: TrendingReview[] };

/** Cards per rail. */
export const POSTS_PER_KIND = 10;
const trending = createKeyedCache<Trending>({ name: "home-trending", version: 1, ttlMs: 10 * 60_000, maxEntries: 1, persist: true });
const KEY = "all";

/** The home page's last trending lists, for painting before the refresh lands. */
export function getCachedTrending(): Trending | null {
  return trending.peek(KEY)?.value ?? null;
}

export function forgetTrending() { trending.forget(); }

const TRENDING_QUERY = `query {
  anime: Page(perPage: 15) { media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ${MEDIA_CARD} } }
  manga: Page(perPage: 15) { media(type: MANGA, sort: TRENDING_DESC, isAdult: false) { ${MEDIA_CARD} } }
  reviews: Page(perPage: 20) { reviews(sort: [CREATED_AT_DESC]) { id userId mediaId summary rating score createdAt user { name avatar { large } } media { id isAdult title { romaji english native userPreferred } coverImage { large } } } }
}`;

type ReviewRow = {
  id: number; userId: number; mediaId: number; summary: string | null; rating: number | null; score: number | null; createdAt: number;
  user: { name: string; avatar: { large: string | null } | null } | null;
  media: { id: number; isAdult: boolean | null; title: MediaRow["title"]; coverImage: { large: string | null } | null } | null;
};

/**
 * What is busy on AniList right now: the trending anime and manga, and the newest reviews (the best voted of them
 * first). One request for all three, so Home costs a single call against AniList's rate limit.
 */
export async function fetchTrending(force = false, showCached?: (value: Trending) => void): Promise<Trending> {
  const saved = await trending.read(KEY);
  if (saved) {
    rememberMedia([...saved.value.anime, ...saved.value.manga]);
    showCached?.(saved.value);
    if (!force && trending.isFresh(saved)) return saved.value;
  }
  return trending.load(KEY, () => downloadTrending(force));
}

async function downloadTrending(force: boolean): Promise<Trending> {
  const data = await gql<{ anime: { media: MediaRow[] }; manga: { media: MediaRow[] }; reviews: { reviews: ReviewRow[] } }>(TRENDING_QUERY, {}, { priority: "background", cacheMs: force ? 0 : undefined, cacheTags: ["media-stats", "reviews"] });
  rememberMedia([...data.anime.media, ...data.manga.media]);
  const reviews = data.reviews.reviews
    .filter((row) => row.media && !row.media.isAdult && row.summary)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.createdAt - a.createdAt)
    .map((row): TrendingReview => ({
      kind: "review", key: `review-${row.id}`, id: String(row.id), userId: String(row.userId), malId: row.mediaId,
      anime: preferredTitle(row.media?.title ?? null), cover: row.media?.coverImage?.large ?? null, summary: row.summary ?? "",
      createdAt: new Date(row.createdAt * 1000).toISOString(), score: row.score ? row.score / 10 : null, likeCount: row.rating ?? 0,
      username: row.user?.name ?? "AniList member", avatarUrl: row.user?.avatar?.large ?? null, spoilerFree: false,
    }));
  return { anime: data.anime.media.map(mediaToAnime), manga: data.manga.media.map(mediaToAnime), reviews };
}
