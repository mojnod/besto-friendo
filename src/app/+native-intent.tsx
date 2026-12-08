const MAX_SYSTEM_PATH_LENGTH = 8192;

/**
 * Checks a link Android opened in the app (besto://…, including the AniList sign-in redirect) before Expo Router reads
 * it. Besto Friendo claims no website, so a web address that reaches here goes to Home; app links pass through.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (path.length > MAX_SYSTEM_PATH_LENGTH) return "/";
  try {
    if (/^https?:\/\//i.test(path)) return "/";
    // Expo Router's query parser attempts expensive recovery from malformed percent encoding.
    // Validate the raw query before it reaches that parser and preserve valid escapes as provided.
    const [withoutFragment] = path.split("#", 1);
    const queryStart = withoutFragment.indexOf("?");
    if (queryStart !== -1) decodeURIComponent(withoutFragment.slice(queryStart + 1));
    return path;
  } catch {
    return "/";
  }
}
