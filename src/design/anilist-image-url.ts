const COVER_LARGE = /^(https:\/\/s4\.anilist\.co\/file\/anilistcdn\/media\/(?:anime|manga)\/cover\/)large(\/bx\d+-[^/?#]+\.(?:jpe?g|png|webp))$/i;
const AVATAR_LARGE = /^(https:\/\/s4\.anilist\.co\/file\/anilistcdn\/user\/avatar\/)large(\/[^/?#]+\.(?:jpe?g|png|webp))$/i;

/**
 * Picks the smallest crisp AniList CDN cover variant for a rendered logical width (assuming up to ~2.5x DPI).
 * AniList's `extraLarge` maps to `/cover/large/` (~460px), `large` to `/cover/medium/` (~230px), and `medium`
 * to `/cover/small/` (~100px). Non-matching URLs are returned untouched.
 */
export function optimizeAniListCoverUrl(uri: string | null | undefined, width: number): string | null | undefined {
  if (!uri || !Number.isFinite(width) || width <= 0) return uri;
  const match = COVER_LARGE.exec(uri);
  if (!match) return uri;
  if (width <= 44) return `${match[1]}small${match[2]}`;
  if (width <= 120) return `${match[1]}medium${match[2]}`;
  return uri;
}

/**
 * Picks AniList's `/avatar/medium/` variant (~100px) for small feed/list avatars (`size <= 48`),
 * keeping `/avatar/large/` for profile headers and larger portraits.
 */
export function optimizeAniListAvatarUrl(uri: string | null | undefined, size: number): string | null | undefined {
  if (!uri || !Number.isFinite(size) || size <= 0 || size > 48) return uri;
  const match = AVATAR_LARGE.exec(uri);
  if (!match) return uri;
  return `${match[1]}medium${match[2]}`;
}
