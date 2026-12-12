import { type MediaKind } from "./anime";
import { fetchUserFeed, type FeedPage, type FeedPost } from "./anilist/activity";
import { fetchUserStats, type UserMediaStats } from "./anilist/user-stats";
import { readSavedUserProfile } from "./anilist/users";
import { createKeyedCache } from "./keyed-cache";
import { fetchProfileReviews, type ProfileReview } from "./profile-reviews";

/**
 * A profile's tabs, kept on the device as well as in memory, so opening a profile (above all your own) shows its
 * Analytics, Activity and Reviews straight away and asks AniList again behind them:
 *
 *   - a copy younger than its tab's freshness is shown as it is, with no request;
 *   - an older one is shown at once and replaced when AniList answers;
 *   - pulling to refresh always asks.
 *
 * The header comes from users.ts, which keeps profiles the same way, and the list from quick-log.ts. All of it lives
 * under the device cache's prefix, so signing out clears it.
 */

export const PROFILE_STATS_FRESH_MS = 15 * 60_000;
export const PROFILE_ACTIVITY_FRESH_MS = 60_000;
export const PROFILE_REVIEWS_FRESH_MS = 15 * 60_000;

/** Stats are wrapped so "AniList has none" (null) can be kept too. */
type SavedStats = { stats: UserMediaStats | null };

export const profileStatsCache = createKeyedCache<SavedStats>({ name: "profile-stats", version: 1, ttlMs: PROFILE_STATS_FRESH_MS, maxEntries: 12, persist: true });
export const profileActivityCache = createKeyedCache<FeedPage>({
  name: "profile-activity", version: 1, ttlMs: PROFILE_ACTIVITY_FRESH_MS, maxEntries: 12,
  persist: {
    serialize: (page) => page,
    deserialize: (saved) => {
      const page = saved as Partial<FeedPage> | null;
      return page && Array.isArray(page.posts) && typeof page.hasMore === "boolean" ? { posts: page.posts, hasMore: page.hasMore, page: 1 } : null;
    },
  },
});
export const profileReviewsCache = createKeyedCache<ProfileReview[]>({
  name: "profile-reviews", version: 1, ttlMs: PROFILE_REVIEWS_FRESH_MS, maxEntries: 12,
  persist: { serialize: (reviews) => reviews, deserialize: (saved) => Array.isArray(saved) ? saved as ProfileReview[] : null },
});

const statsKey = (userId: string, kind: MediaKind) => `${userId}:${kind}`;

/** Analytics for one kind: `show` gets the saved stats at once, then AniList's. */
export function paintProfileStats(userId: string, kind: MediaKind, show: (stats: UserMediaStats | null, fresh: boolean) => void, force = false) {
  return profileStatsCache.paint(statsKey(userId, kind), async () => ({ stats: await fetchUserStats(userId, kind, true) }), (saved, fresh) => show(saved.stats, fresh), { force });
}

export const peekProfileStats = (userId: string, kind: MediaKind) => profileStatsCache.peek(statsKey(userId, kind))?.value.stats;

/** The first page of a member's activity: `show` gets the saved page at once, then AniList's. */
export function paintProfileActivity(userId: string, show: (page: FeedPage, fresh: boolean) => void, force = false) {
  return profileActivityCache.paint(userId, () => fetchUserFeed(userId, "all", 1, undefined, force), show, { force });
}

export const peekProfileActivity = (userId: string) => profileActivityCache.peek(userId)?.value;

/**
 * Keeps the saved first page in step with what the member just did on it (posted, deleted, liked), so coming back
 * does not show the page from before and then jump.
 */
export function patchProfileActivity(userId: string, change: (posts: FeedPost[]) => FeedPost[]) {
  profileActivityCache.patch(userId, (page) => ({ ...page, posts: change(page.posts) }));
}

export function paintProfileReviews(userId: string, show: (reviews: ProfileReview[], fresh: boolean) => void, force = false) {
  return profileReviewsCache.paint(userId, () => fetchProfileReviews(userId), show, { force });
}

export const peekProfileReviews = (userId: string) => profileReviewsCache.peek(userId)?.value;

/**
 * Reads the member's own saved profile into memory as soon as they are known, so the Profile tab's first frame has
 * it. Nothing is fetched.
 */
export function warmOwnProfile(userId: string) {
  void readSavedUserProfile(userId);
  void profileStatsCache.read(statsKey(userId, "anime")).catch(() => null);
  void profileStatsCache.read(statsKey(userId, "manga")).catch(() => null);
  void profileActivityCache.read(userId).catch(() => null);
  void profileReviewsCache.read(userId).catch(() => null);
}

const PROFILE_PARTS = ["library", "stats:anime", "stats:manga", "activity", "reviews"] as const;
export type ProfilePart = typeof PROFILE_PARTS[number];
const refreshRequests = new Map<string, Set<ProfilePart>>();

/** The member asked for their profile to be reloaded: the next load of each part goes to AniList, saved copy or not. */
export function requestProfileRefresh(userId: string) {
  refreshRequests.set(userId, new Set(PROFILE_PARTS));
}

/** Whether this part's next load must skip a fresh saved copy. Answers true once per request. */
export function takeProfileRefresh(userId: string, part: ProfilePart): boolean {
  return refreshRequests.get(userId)?.delete(part) ?? false;
}

/** Sign-out: forget what is in memory (the saved copies go with the rest of the device cache). */
export function forgetProfileCaches() {
  profileStatsCache.forget();
  profileActivityCache.forget();
  profileReviewsCache.forget();
  refreshRequests.clear();
}
