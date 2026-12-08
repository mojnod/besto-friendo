import { gql, mutate } from "./anilist/client";
import { currentUserId } from "./session";
import { loadAnimeDetail } from "./title-page-cache";
import { type StreamingProvider } from "./anime-detail";

export type { StreamingProvider };
export type AnimeReviewFilter = "Popular" | "Newest" | "Friends" | "You";

/**
 * AniList reviews. AniList reviews are long-form (a 20–120 character summary and at least 2,200 characters of body)
 * and are voted on rather than liked: "likes" here are AniList's up-votes.
 */
export type AnimeReview = {
  id: string;
  animeId: number;
  userId: string;
  username: string;
  avatarUrl: string | null;
  summary: string;
  /** The review body in AniList markdown. */
  content: string;
  createdAt: string;
  /** The writer's score out of 10. */
  score: number | null;
  likeCount: number;
  ratingAmount: number;
  likedByMe: boolean;
  dislikedByMe: boolean;
  private: boolean;
  siteUrl: string | null;
  /** AniList has no spoiler flag on reviews; every review is treated as possibly containing spoilers. */
  spoilerFree: boolean;
};

export const reviewActivityKey = (reviewId: string) => `review:${reviewId}`;

export const REVIEW_FIELDS = `id userId mediaId summary body(asHtml: false) rating ratingAmount userRating score private siteUrl createdAt user { id name avatar { large } }`;

export type ReviewRow = {
  id: number; userId: number; mediaId: number; summary: string | null; body: string | null; rating: number | null; ratingAmount: number | null;
  userRating: "NO_VOTE" | "UP_VOTE" | "DOWN_VOTE" | null; score: number | null; private: boolean | null; siteUrl: string | null; createdAt: number;
  user: { id: number; name: string; avatar: { large: string | null } | null } | null;
};

export function mapReview(row: ReviewRow): AnimeReview {
  return {
    id: String(row.id),
    animeId: row.mediaId,
    userId: String(row.userId),
    username: row.user?.name ?? "AniList member",
    avatarUrl: row.user?.avatar?.large ?? null,
    summary: row.summary ?? "",
    content: row.body ?? "",
    createdAt: new Date(row.createdAt * 1000).toISOString(),
    score: row.score ? row.score / 10 : null,
    likeCount: row.rating ?? 0,
    ratingAmount: row.ratingAmount ?? 0,
    likedByMe: row.userRating === "UP_VOTE",
    dislikedByMe: row.userRating === "DOWN_VOTE",
    private: Boolean(row.private),
    siteUrl: row.siteUrl,
    spoilerFree: false,
  };
}

/** Streaming services AniList lists for the title (its external links of type STREAMING). */
export async function fetchStreamingProviders(animeId: number): Promise<StreamingProvider[]> {
  const detail = await loadAnimeDetail(animeId);
  return detail?.providers ?? [];
}

export function sortAnimeReviews(rows: AnimeReview[]): AnimeReview[] {
  return [...rows].sort((a, b) => b.likeCount - a.likeCount || b.createdAt.localeCompare(a.createdAt));
}

const REVIEWS_QUERY = `query ($mediaId: Int, $userId: Int, $sort: [ReviewSort], $page: Int) {
  Page(page: $page, perPage: 25) { reviews(mediaId: $mediaId, userId: $userId, sort: $sort) { ${REVIEW_FIELDS} } }
}`;

const FOLLOWING_QUERY = `query ($userId: Int!, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } following(userId: $userId) { id } } }`;

async function followingIds(userId: number): Promise<Set<number>> {
  const ids = new Set<number>();
  for (let page = 1; page <= 4; page++) {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; following: { id: number }[] } }>(FOLLOWING_QUERY, { userId, page });
    for (const user of data.Page.following) ids.add(user.id);
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  return ids;
}

export async function fetchAnimeReviews(animeId: number, filter: AnimeReviewFilter = "Popular"): Promise<AnimeReview[]> {
  const viewer = currentUserId();
  if (filter === "You") {
    if (!viewer) return [];
    const data = await gql<{ Page: { reviews: ReviewRow[] } }>(REVIEWS_QUERY, { mediaId: animeId, userId: Number(viewer), page: 1 });
    return data.Page.reviews.map(mapReview);
  }
  const sort = filter === "Newest" || filter === "Friends" ? ["CREATED_AT_DESC"] : ["RATING_DESC", "CREATED_AT_DESC"];
  const data = await gql<{ Page: { reviews: ReviewRow[] } }>(REVIEWS_QUERY, { mediaId: animeId, sort, page: 1 });
  const reviews = data.Page.reviews.map(mapReview);
  if (filter !== "Friends") return reviews;
  if (!viewer) return [];
  const following = await followingIds(Number(viewer));
  return reviews.filter((review) => following.has(Number(review.userId)));
}

export async function fetchAnimeReview(reviewId: string): Promise<AnimeReview | null> {
  const id = Number(reviewId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const data = await gql<{ Review: ReviewRow | null }>(`query ($id: Int) { Review(id: $id) { ${REVIEW_FIELDS} } }`, { id }).catch((cause) => {
    if ((cause as { status?: number }).status === 404) return { Review: null };
    throw cause;
  });
  return data.Review ? mapReview(data.Review) : null;
}

/** Up-vote, down-vote or clear the viewer's vote on a review. */
export async function rateReview(reviewId: string, vote: "UP_VOTE" | "DOWN_VOTE" | "NO_VOTE"): Promise<AnimeReview> {
  const data = await mutate<{ RateReview: ReviewRow }>(`mutation ($reviewId: Int, $rating: ReviewRating) { RateReview(reviewId: $reviewId, rating: $rating) { ${REVIEW_FIELDS} } }`, { reviewId: Number(reviewId), rating: vote });
  return mapReview(data.RateReview);
}
