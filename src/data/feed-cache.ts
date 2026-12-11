import type { FeedPage } from "./anilist/activity";
import { onAniListForget } from "./anilist/client";
import { createKeyedCache } from "./keyed-cache";

/** The feed's filter, with the forum category when it shows threads ("forum:5"). */
type FeedKey = string;

/**
 * The first page of each Socials feed, kept on the device so Socials opens with posts on screen, and so leaving it
 * for a moment does not cost another AniList request.
 *
 *   - a copy under a minute old is shown as it is, with no query;
 *   - an older one is shown at once and refreshed.
 *
 * Whatever the member does that changes what a feed shows (posts, replies, follows, hides someone, rates a title)
 * calls invalidateFeeds(), so the next visit loads again.
 */
export const FEED_FRESH_MS = 60_000;

export type FeedTab = "Following" | "Global" | "You";
export type FeedSnapshot = FeedPage & { at: number };

const feeds = createKeyedCache<FeedPage>({
  name: "socials-feed",
  version: 2, // 2: Following no longer carries your own posts.
  ttlMs: FEED_FRESH_MS,
  maxEntries: 18,
  persist: {
    serialize: (page) => page,
    deserialize: (saved) => {
      const page = saved as Partial<FeedPage> | null;
      return page && Array.isArray(page.posts) && typeof page.hasMore === "boolean" ? { posts: page.posts, hasMore: page.hasMore, page: 1 } : null;
    },
  },
});

const key = (viewerId: string | null, tab: FeedTab, filter: FeedKey) => `${viewerId ?? "guest"}:${tab}:${filter}`;
type FeedInvalidation = "own-list";
const invalidationListeners = new Set<(reason?: FeedInvalidation) => void>();

export async function readCachedFeed(viewerId: string | null, tab: FeedTab, filter: FeedKey): Promise<FeedSnapshot | null> {
  const entry = await feeds.read(key(viewerId, tab, filter));
  return entry ? { ...entry.value, at: entry.at } : null;
}

export function writeFeed(viewerId: string | null, tab: FeedTab, filter: FeedKey, page: FeedPage) {
  feeds.write(key(viewerId, tab, filter), { ...page, page: 1 });
}

export function feedFresh(snapshot: FeedSnapshot, now?: number): boolean {
  return feeds.isFresh({ value: snapshot, at: snapshot.at }, now);
}

/** Something the member did changed what the feeds show: copies from before now are out of date. */
export function invalidateFeeds(now?: number, reason?: FeedInvalidation) {
  feeds.invalidateAll(now);
  for (const listener of [...invalidationListeners]) listener(reason);
}

export function subscribeFeedsInvalidated(listener: (reason?: FeedInvalidation) => void): () => void {
  invalidationListeners.add(listener);
  return () => { invalidationListeners.delete(listener); };
}

/** Sign-out: no member's feed is left in memory. */
export function forgetFeeds() {
  feeds.forget();
}

if (typeof onAniListForget === "function") onAniListForget(forgetFeeds);
