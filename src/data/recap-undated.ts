import { loadQuickLogEntry, loadQuickLogWatch, saveQuickLogWatchDates } from "./quick-log";

/** "I watched it the day I marked it finished": that calendar day becomes the watch's start and finish dates. */
export async function dateWatchOnFinishDay(userId: string, malId: number, finishedAt: string, timeZone: string) {
  const day = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(finishedAt));
  const [entry, watch] = await Promise.all([loadQuickLogEntry(userId, malId), loadQuickLogWatch(userId, malId)]);
  await saveQuickLogWatchDates(userId, malId, watch, day, day, entry, false);
}
