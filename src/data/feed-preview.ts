import type { AnimeReview } from "./anime-community";
import type { FeedPost } from "./anilist/activity";

/**
 * The feed's own copy of a post or review, kept as you open it, so the page it opens draws at once while it reads
 * the full post again. A few recent ones only.
 */
const KEPT = 24;
const posts = new Map<string, FeedPost>();
type ReviewPreview = { review: AnimeReview; title?: string; cover?: string | null };
const reviewPreviews = new Map<string, ReviewPreview>();

function keep<V>(map: Map<string, V>, key: string, value: V) {
  map.delete(key);
  map.set(key, value);
  while (map.size > KEPT) map.delete(map.keys().next().value!);
}

export function rememberPost(post: FeedPost) { keep(posts, post.id, post); }
export function postPreview(id: string | undefined): FeedPost | null { return id ? posts.get(id) ?? null : null; }

export function rememberReviewPreview(review: AnimeReview, title?: string, cover?: string | null) {
  keep(reviewPreviews, review.id, { review, title, cover });
}

export function getReviewPreview(id: string | undefined): ReviewPreview | null {
  return id ? reviewPreviews.get(id) ?? null : null;
}
