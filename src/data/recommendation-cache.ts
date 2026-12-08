import { readDeviceCache, writeDeviceCache } from "./device-cache";
import type { HomeRecommendation } from "./home-feed";

// The picks on Home and Search come from get_recommendations, which scores the whole catalog and
// searches other members' ratings. It is the most expensive call the app makes, and a member's
// picks barely change between visits, so a list stays good for a few hours. Anything that changes
// what the picks should be (a new rating or status, an action on a pick, an import) marks the list
// stale, and an explicit pull to refresh skips the wait.

/** How long a list of picks is served without asking the server again. */
export const RECOMMENDATIONS_FRESH_MS = 3 * 60 * 60 * 1000;
/** A member with too few ratings gets no picks; ask again sooner, as they may have rated since. */
export const EMPTY_RECOMMENDATIONS_FRESH_MS = 10 * 60 * 1000;

/**
 * `items` stay in the server's ranked order. `seed` is the shuffle the member last asked for with a pull to
 * refresh (see shuffleRecommendations in home-feed); without one, the day's seed is used.
 */
export type RecommendationsEntry = { at: number; items: HomeRecommendation[]; seed?: string };

// The same key this list has always used, so a list stored before freshness was tracked still paints.
// v2: picks now mix in manga and Besto Type picks; a v1 list (anime only) is left to expire unread.
const entryKey = (userId: string) => `recommendations:v2:${userId}`;
const revisions = new Map<string, number>();

/** A recommendation request started before a library change must not satisfy a refill after that change. */
export function recommendationsRevision(userId: string): number { return revisions.get(userId) ?? 0; }

/** Reads what is stored. A bare list, from before the time was kept, still paints but is stale. */
export function parseRecommendationsEntry(stored: unknown): RecommendationsEntry | null {
  if (Array.isArray(stored)) return { at: 0, items: stored as HomeRecommendation[] };
  const candidate = stored as Partial<RecommendationsEntry> | null;
  if (candidate && typeof candidate === "object" && Array.isArray(candidate.items) && typeof candidate.at === "number" && Number.isFinite(candidate.at)) {
    return { at: candidate.at, items: candidate.items, ...(typeof candidate.seed === "string" ? { seed: candidate.seed } : {}) };
  }
  return null;
}

/** Whether the list can be served without asking the server. A clock set back makes it stale. */
export function recommendationsFresh(entry: RecommendationsEntry, now: number): boolean {
  const age = now - entry.at;
  if (age < 0) return false;
  return age < (entry.items.length ? RECOMMENDATIONS_FRESH_MS : EMPTY_RECOMMENDATIONS_FRESH_MS);
}

export async function readRecommendationsEntry(userId: string): Promise<RecommendationsEntry | null> {
  return parseRecommendationsEntry(await readDeviceCache<unknown>(entryKey(userId)));
}

/** Stores a list. `at` defaults to now; pass an older time to rewrite a list without making it look new. */
export function writeRecommendationsEntry(userId: string, items: HomeRecommendation[], at = Date.now(), seed?: string) {
  writeDeviceCache(entryKey(userId), { at, items, seed } satisfies RecommendationsEntry);
}

/**
 * Something changed what this member's picks should be. The stored list still paints while the next
 * visit fetches a new one. `dropId` also takes a pick the member dismissed out of the stored list, so it
 * cannot paint again before that fetch. Never throws: marking a list stale must not break the save that asked.
 */
export async function markRecommendationsStale(userId: string, dropId?: number): Promise<void> {
  revisions.set(userId, recommendationsRevision(userId) + 1);
  try {
    const entry = await readRecommendationsEntry(userId);
    const items = dropId == null ? entry?.items : entry?.items.filter((item) => item.anime.id !== dropId);
    if (entry && items && (entry.at !== 0 || items.length !== entry.items.length)) writeRecommendationsEntry(userId, items, 0, entry.seed);
  } catch { /* Nothing stored, or storage unavailable. */ }
}
