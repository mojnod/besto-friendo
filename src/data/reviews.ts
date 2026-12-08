import { invalidateFeeds } from "./feed-cache";
import { gql, mutate } from "./anilist/client";
import { fetchOwnEntry, saveEntry } from "./anilist/library";
import { mapReview, type AnimeReview } from "./anime-community";

/**
 * Two kinds of writing, both stored on AniList:
 * - Notes: a short note on the member's list entry (AniList shows it on their list). This is the box in Quick Log.
 * - Reviews: AniList's long-form reviews, with a summary and a score, which everyone can read and vote on.
 */
export const NOTE_MAX_LENGTH = 2000;
export const REVIEW_SUMMARY_MIN = 20;
export const REVIEW_SUMMARY_MAX = 120;
export const REVIEW_BODY_MIN = 2200;

export async function loadMyNote(mediaId: number): Promise<string> {
  const entry = await fetchOwnEntry(mediaId);
  return entry?.entry?.notes ?? "";
}

export async function saveMyNote(mediaId: number, note: string): Promise<void> {
  const text = note.trim();
  if (text.length > NOTE_MAX_LENGTH) throw new Error(`Notes can be up to ${NOTE_MAX_LENGTH.toLocaleString()} characters.`);
  await saveEntry(mediaId, { notes: text || null });
  invalidateFeeds();
}

export type ReviewDraft = { summary: string; body: string; score: number; private: boolean };

/** Why this draft cannot be published yet, or null when it can. */
export function reviewDraftError(draft: ReviewDraft): string | null {
  const summary = draft.summary.trim();
  const body = draft.body.trim();
  if (summary.length < REVIEW_SUMMARY_MIN) return `The summary needs at least ${REVIEW_SUMMARY_MIN} characters.`;
  if (summary.length > REVIEW_SUMMARY_MAX) return `The summary can be up to ${REVIEW_SUMMARY_MAX} characters.`;
  if (body.length < REVIEW_BODY_MIN) return `AniList reviews need at least ${REVIEW_BODY_MIN.toLocaleString()} characters (${body.length.toLocaleString()} so far).`;
  if (!(draft.score >= 1 && draft.score <= 10)) return "Give the title a score from 1 to 10.";
  return null;
}

const REVIEW_FIELDS = `id userId mediaId summary body(asHtml: false) rating ratingAmount userRating score private siteUrl createdAt user { id name avatar { large } }`;

/** The member's own AniList review of a title, if they wrote one. */
export async function loadMyReview(userId: string, mediaId: number): Promise<AnimeReview | null> {
  const data = await gql<{ Page: { reviews: Parameters<typeof mapReview>[0][] } }>(
    `query ($userId: Int, $mediaId: Int) { Page(perPage: 1) { reviews(userId: $userId, mediaId: $mediaId) { ${REVIEW_FIELDS} } } }`,
    { userId: Number(userId), mediaId },
  );
  const row = data.Page.reviews[0];
  return row ? mapReview(row) : null;
}

/** Publish or update the member's review. AniList allows one review per member and title. */
export async function saveMyReview(mediaId: number, draft: ReviewDraft, reviewId?: string): Promise<AnimeReview> {
  const problem = reviewDraftError(draft);
  if (problem) throw new Error(problem);
  const data = await mutate<{ SaveReview: Parameters<typeof mapReview>[0] }>(
    `mutation ($id: Int, $mediaId: Int, $summary: String, $body: String, $score: Int, $private: Boolean) {
      SaveReview(id: $id, mediaId: $mediaId, summary: $summary, body: $body, score: $score, private: $private) { ${REVIEW_FIELDS} }
    }`,
    { id: reviewId ? Number(reviewId) : undefined, mediaId, summary: draft.summary.trim(), body: draft.body.trim(), score: Math.round(draft.score * 10), private: draft.private },
  );
  invalidateFeeds();
  return mapReview(data.SaveReview);
}

export async function deleteMyReview(reviewId: string): Promise<void> {
  await mutate(`mutation ($id: Int) { DeleteReview(id: $id) { deleted } }`, { id: Number(reviewId) });
  invalidateFeeds();
}
