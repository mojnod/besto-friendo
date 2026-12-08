import type { Anime } from "./anime";
import { notYetAired, type AiredInfo } from "./aired-episodes";

export function trackingCandidates(library: readonly Anime[]): Anime[] {
  return library.filter((anime) => anime.status === "watching" && (!anime.episodes || anime.watched < anime.episodes));
}

/** Most recently watched first; only a confirmed wait for an upcoming episode moves a show down. */
export function continueTracking(candidates: readonly Anime[], airedInfo: ReadonlyMap<number, AiredInfo>, now = Date.now()): Anime[] {
  const ready: Anime[] = [];
  const waiting: Anime[] = [];
  for (const anime of candidates) {
    const nextEpisodePending = anime.airing && notYetAired(anime.watched, airedInfo.get(anime.id), now);
    (nextEpisodePending ? waiting : ready).push(anime);
  }
  return [...ready, ...waiting];
}
