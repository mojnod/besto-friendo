import { auth } from "./auth";
import { fetchCatalogRows } from "./catalog-api";
import { getCachedQuickLogLibrary, loadQuickLogLibrary } from "./quick-log";
import { readLocal, updateLocal } from "./local-store";
import { titleVector, type TasteTitle } from "./besto-type";

export type QuickRateReason = "matches_favorites" | "in_library_unrated" | "curated_cold_start" | "fills_taste_gap" | "popular_familiar";
export type QuickRateCandidate = {
  id: number;
  title: string;
  cover: string | null;
  year: number | null;
  episodes: number | null;
  reason: QuickRateReason;
};
export type QuickRateSkip = "skipped" | "unknown";

export const QUICK_RATE_REASON_LABEL: Record<QuickRateReason, string> = {
  in_library_unrated: "In your library, not rated yet",
  matches_favorites: "Close to your favorites",
  fills_taste_gap: "Something different for your taste",
  curated_cold_start: "A good place to start",
  popular_familiar: "Popular on AniList",
};

const SKIPPED = "quick-rate-skipped";

/** How much a title shares with the member's top-rated ones, by what it is about (genres and tags). */
function closeness(title: TasteTitle, loved: TasteTitle[]): number {
  if (!loved.length) return 0;
  const vector = titleVector(title);
  let best = 0;
  for (const other of loved) {
    const theirs = titleVector(other);
    let dot = 0, a = 0, b = 0;
    for (const axis of Object.keys(vector) as (keyof typeof vector)[]) { dot += vector[axis] * theirs[axis]; a += vector[axis] ** 2; b += theirs[axis] ** 2; }
    if (a && b) best = Math.max(best, dot / Math.sqrt(a * b));
  }
  return best;
}

/**
 * The quick-rate queue, worked out on the phone: titles on the member's AniList list that they watched but never
 * rated come first, then popular AniList titles they have not logged, closest to their favourites first. Titles they
 * skipped or have not seen are left out (kept on this phone).
 */
export async function fetchQuickRateCandidates(limit = 24, onlyLibrary = false): Promise<QuickRateCandidate[]> {
  const { data: { session } } = await auth.getSession();
  if (!session) return [];
  const userId = session.user.id;
  const [library, skipped] = await Promise.all([
    getCachedQuickLogLibrary(userId) ?? loadQuickLogLibrary(userId, { persist: true }),
    readLocal<number[]>(SKIPPED, userId, []),
  ]);
  const hidden = new Set(skipped);
  const unrated = library.filter((anime) => anime.score == null && anime.status && anime.status !== "planned" && !hidden.has(anime.id))
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .map((anime) => ({ id: anime.id, title: anime.title, cover: anime.cover ?? null, year: anime.year ?? null, episodes: anime.episodes ?? null, reason: "in_library_unrated" as const }));
  if (onlyLibrary || unrated.length >= limit) return unrated.slice(0, limit);
  const logged = new Set(library.map((anime) => anime.id));
  const loved = library.filter((anime) => (anime.score ?? 0) >= 8 || anime.favorite).slice(0, 40);
  const catalog = await fetchCatalogRows().catch(() => []);
  const fresh = catalog.filter((anime) => !logged.has(anime.id) && !hidden.has(anime.id) && !anime.unreleased && anime.cover)
    .slice(0, 300)
    .map((anime) => ({ anime, close: closeness(anime, loved) }))
    .sort((a, b) => b.close - a.close || (b.anime.popularity ?? 0) - (a.anime.popularity ?? 0))
    .map(({ anime, close }) => ({ id: anime.id, title: anime.title, cover: anime.cover ?? null, year: anime.year ?? null, episodes: anime.episodes ?? null,
      reason: (!loved.length ? "curated_cold_start" : close > 0.8 ? "matches_favorites" : "popular_familiar") as QuickRateReason }));
  return [...unrated, ...fresh].slice(0, limit);
}

/** "Skip" and "Haven't seen it" keep the title out of the queue next time, on this phone. */
export async function suppressQuickRate(userId: string, mediaId: number, _reason: QuickRateSkip) {
  await updateLocal<number[]>(SKIPPED, userId, [], (current) => current.includes(mediaId) ? current : [...current, mediaId].slice(-2000));
}
