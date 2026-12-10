import type { Anime } from "./anime";
import { cachedMedia, readSavedMedia } from "./anilist/media-cache";
import { predictScore, type Prediction } from "./besto-type";
import { readCachedQuickLogLibrary } from "./quick-log";
import { currentUserId } from "./session";

export type ScorePrediction = Prediction;

const plainPredictions = new WeakMap<readonly Anime[], Map<number, Prediction | null>>();
const votedPredictions = new WeakMap<readonly Anime[], Map<number, Prediction | null>>();
const taggedPlainTitles = new WeakMap<readonly Anime[], Set<number>>();

/** Rate-sheet suggestions use only the member's saved library and media already seen by the app. */
export async function loadScorePrediction(title: Anime, signal?: AbortSignal): Promise<ScorePrediction | null> {
  if (signal?.aborted || !Number.isInteger(title.id) || title.id <= 0) return null;
  const member = currentUserId();
  if (!member) return null;
  const [library, saved] = await Promise.all([readCachedQuickLogLibrary(member), readSavedMedia(title.id)]);
  if (!library || signal?.aborted || currentUserId() !== member) return null;
  const known = cachedMedia(title.id);
  const target = {
    ...title,
    community: known?.community || saved?.anime.community || title.community,
    genres: known?.genres.length ? known.genres : saved?.anime.genres.length ? saved.anime.genres : title.genres,
    tags: known?.tags ?? saved?.anime.tags ?? title.tags,
  };
  const hasVotes = Boolean(saved?.recommendations?.length);
  const hasTags = Boolean(target.tags?.length);
  const cache = hasVotes ? votedPredictions : plainPredictions;
  let byTitle = cache.get(library);
  if (byTitle?.has(title.id)) {
    if (hasVotes || !hasTags || taggedPlainTitles.get(library)?.has(title.id)) {
      return byTitle.get(title.id) ?? null;
    }
  }
  const prediction = predictScore(target, library, new Map(saved?.recommendations));
  if (!byTitle) {
    byTitle = new Map();
    cache.set(library, byTitle);
  }
  byTitle.set(title.id, prediction);
  if (!hasVotes && hasTags) {
    let tagged = taggedPlainTitles.get(library);
    if (!tagged) {
      tagged = new Set();
      taggedPlainTitles.set(library, tagged);
    }
    tagged.add(title.id);
  }
  return prediction;
}
