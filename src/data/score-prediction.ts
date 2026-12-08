import { auth } from "./auth";
import { gql } from "./anilist/client";
import { MEDIA_TASTE, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { getCachedQuickLogLibrary, loadQuickLogLibrary } from "./quick-log";
import { predictScore, type Prediction } from "./besto-type";

/**
 * The member's likely score for a title, worked out on the phone (besto-type/engine.ts predictScore): how they score
 * against AniList's community, nudged by how they scored the titles most like this one. The title's tags and its
 * AniList recommendations come from one AniList read. Null means "no prediction to stand behind": signed out, under
 * 15 ratings, or too little similar evidence. The rate sheet then shows its plain slider.
 */
export type ScorePrediction = Prediction;

const FRESH_MS = 10 * 60_000;
const cache = new Map<string, { at: number; value: ScorePrediction | null }>();
const requests = new Map<string, Promise<ScorePrediction | null>>();

type TargetRow = MediaRow & { recommendations?: { nodes: ({ rating?: number | null; mediaRecommendation?: { id: number } | null } | null)[] } | null };

/** What is held for this member and title, or undefined when nothing fresh is. Null is a held "no prediction". */
export function getCachedScorePrediction(userId: string, mediaId: number): ScorePrediction | null | undefined {
  const held = cache.get(`${userId}:${mediaId}`);
  return held && Date.now() - held.at < FRESH_MS ? held.value : undefined;
}

/** A saved rating changes the member's line: predictions held for them are worked out again next time. */
export function forgetScorePredictions(userId: string) {
  for (const key of cache.keys()) if (key.startsWith(`${userId}:`)) cache.delete(key);
}

export async function loadScorePrediction(mediaId: number): Promise<ScorePrediction | null> {
  if (!Number.isInteger(mediaId) || mediaId <= 0) return null;
  const { data: { session } } = await auth.getSession();
  if (!session) return null;
  const userId = session.user.id;
  const key = `${userId}:${mediaId}`;
  const held = getCachedScorePrediction(userId, mediaId);
  if (held !== undefined) return held;
  const pending = requests.get(key);
  if (pending) return pending;
  const request = (async () => {
    const [library, data] = await Promise.all([
      getCachedQuickLogLibrary(userId) ?? loadQuickLogLibrary(userId, { persist: true }),
      gql<{ Media: TargetRow | null }>(`query ($id: Int) { Media(id: $id) { ${MEDIA_TASTE} recommendations(perPage: 25, sort: [RATING_DESC]) { nodes { rating mediaRecommendation { id } } } } }`, { id: mediaId }),
    ]);
    if (!data.Media) return null;
    const [target] = rememberMedia([data.Media]);
    const recommendations = new Map<number, number>();
    for (const node of data.Media.recommendations?.nodes ?? []) {
      if (node?.mediaRecommendation && (node.rating ?? 0) > 0) recommendations.set(node.mediaRecommendation.id, node.rating ?? 0);
    }
    const value = target ? predictScore(target, library, recommendations) : null;
    cache.set(key, { at: Date.now(), value });
    return value;
  })();
  requests.set(key, request);
  try { return await request; }
  finally { if (requests.get(key) === request) requests.delete(key); }
}
