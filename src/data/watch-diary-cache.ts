import { auth } from "./auth";
import { createKeyedCache } from "./keyed-cache";
import { subscribeQuickLogChanges } from "./quick-log";
import type { DiaryEntry } from "./watch-diary";

// Keep private diary months in memory across tab unmounts. Nothing is saved on the device.
export const watchDiaryCache = createKeyedCache<DiaryEntry[]>({ name: "watch-diary", version: 2, ttlMs: 2 * 60_000, maxEntries: 12 });
export const watchDiaryKey = (userId: string, month: string) => `${userId}:${month}:${Intl.DateTimeFormat().resolvedOptions().timeZone}`;

export function invalidateWatchDiary(userId: string) {
  for (const key of watchDiaryCache.keys()) {
    if (key.startsWith(`${userId}:`)) watchDiaryCache.invalidate(key);
  }
  // Also marks requests that started before a save or pull as stale.
  watchDiaryCache.invalidateAll();
}

subscribeQuickLogChanges((userId) => invalidateWatchDiary(userId));
let viewer: string | null | undefined;
auth.onAuthStateChange((event, session) => {
  const next = session?.user.id ?? null;
  if (event !== "INITIAL_SESSION" && next !== viewer) watchDiaryCache.forget();
  viewer = next;
});
