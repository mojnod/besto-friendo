import { isQuickLogRewatching } from "./quick-log";

/** The titles among `watchingIds` that AniList has as a rewatch (REPEATING), from the member's list as last loaded. */
export async function loadRewatchingTitles(userId: string, watchingIds: readonly number[]): Promise<Set<number>> {
  return new Set(watchingIds.filter((id) => isQuickLogRewatching(userId, id)));
}
