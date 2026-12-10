import { cachedMedia } from "./anilist/media-cache";
import { loadAnimeDetail } from "./title-page-cache";

/** The wide image at the top of a title's page: AniList's banner, or null (the page then shows the poster, blurred). */
const cache = new Map<number, string | null>();

/** undefined means unresolved; null means the lookup completed without artwork. */
export function peekAnimeBanner(id: number): string | null | undefined {
  return cache.get(id);
}

export async function fetchAnimeBanner(id: number): Promise<string | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  if (cache.has(id)) return cache.get(id) ?? null;
  const media = cachedMedia(id) ?? (await loadAnimeDetail(id).catch(() => null))?.anime;
  const banner = media?.banner?.startsWith("https://") ? media.banner : null;
  if (media) { cache.set(id, banner); if (cache.size > 64) cache.delete(cache.keys().next().value!); }
  return banner;
}
