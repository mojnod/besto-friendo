import { gql } from "./anilist/client";
import { MEDIA_CARD, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { REVIEW_FIELDS, mapReview, type AnimeReview, type ReviewRow } from "./anime-community";

/** An AniList review with the title it is about, for lists of reviews (a profile's, or Home's newest and top). */
export type ProfileReview = {
  id: string; animeId: number; title: string; cover: string | null;
  /** The review's one-line summary. */
  body: string; score: number | null; likeCount: number; createdAt: string;
  userId: string; username: string; avatarUrl: string | null;
  review: AnimeReview;
};

type Row = ReviewRow & { media?: MediaRow | null };
const QUERY = `query ($userId: Int, $sort: [ReviewSort], $page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage } reviews(userId: $userId, sort: $sort) { ${REVIEW_FIELDS} media { ${MEDIA_CARD} } } }
}`;

function toProfileReview(row: Row): ProfileReview {
  const review = mapReview(row);
  const [anime] = row.media ? rememberMedia([row.media]) : [];
  return {
    id: review.id, animeId: review.animeId, title: anime?.title ?? "Title", cover: anime?.cover ?? null,
    body: review.summary, score: review.score, likeCount: review.likeCount, createdAt: review.createdAt,
    userId: review.userId, username: review.username, avatarUrl: review.avatarUrl, review,
  };
}

export type ReviewPage = { reviews: ProfileReview[]; hasMore: boolean; page: number };

async function page(variables: Record<string, unknown>, pageNumber: number, perPage: number): Promise<ReviewPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; reviews: Row[] } }>(QUERY, { ...variables, page: pageNumber, perPage });
  return { reviews: data.Page.reviews.map(toProfileReview), hasMore: data.Page.pageInfo.hasNextPage, page: pageNumber };
}

/** A member's AniList reviews, newest first. */
export async function fetchProfileReviews(userId: string, limit = 25): Promise<ProfileReview[]> {
  return (await page({ userId: Number(userId), sort: ["CREATED_AT_DESC"] }, 1, Math.min(50, limit))).reviews;
}

/** Reviews across AniList: the newest, or the most up-voted. */
export function fetchReviewsPage(sort: "new" | "top", pageNumber = 1, perPage = 12): Promise<ReviewPage> {
  return page({ sort: sort === "new" ? ["CREATED_AT_DESC"] : ["RATING_DESC"] }, pageNumber, perPage);
}
