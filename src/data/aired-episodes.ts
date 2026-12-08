import { type Anime } from "./anime";
import { getMedia } from "./anilist/media-cache";

/** What AniList's schedule says is out for an airing show, so logging past it can be questioned. */
export type AiredInfo = { aired: number | null; nextAt: string | null; source: string | null; lastAt?: string | null };

/**
 * Whether the member is already at the latest aired episode of a show whose next one is still in the future. A
 * show with no schedule, one that has finished, or a next time that has passed (the cache may lag the broadcast)
 * is never held back.
 */
export function notYetAired(watched: number, info: AiredInfo | undefined, now = Date.now()): boolean {
  return episodeNotOut(watched + 1, info, now);
}

/** Whether this episode number is past the latest aired one of a show whose next episode is still ahead. */
export function episodeNotOut(episode: number, info: AiredInfo | undefined, now = Date.now()): boolean {
  if (!info || info.aired == null || !(info.aired >= 0)) return false;
  if (!info.nextAt) return false;
  const next = Date.parse(info.nextAt);
  if (!Number.isFinite(next) || next <= now) return false;
  return episode > info.aired;
}

/** From AniList's next airing episode on each title (held in media-cache, which lists and searches keep filled). */
export async function loadAiredInfo(ids: readonly number[]): Promise<Map<number, AiredInfo>> {
  const result = new Map<number, AiredInfo>();
  if (!ids.length) return result;
  const media = await getMedia([...ids]).catch(() => new Map<number, Anime>());
  for (const [id, anime] of media) {
    if (!anime.nextEpisode) continue;
    result.set(id, { aired: Math.max(0, anime.nextEpisode.episode - 1), nextAt: new Date(anime.nextEpisode.airingAt * 1000).toISOString(), source: "anilist" });
  }
  return result;
}
