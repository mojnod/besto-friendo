import type { Anime } from "./anime";

// Full-strength colors shared by the watch-status bar, rating stacks and their legends.
export const statuses = [
  { key: "watching", label: "Watching", color: "#5AA9F0" },
  { key: "completed", label: "Completed", color: "#4CD79B" },
  { key: "on_hold", label: "On hold", color: "#B88AF5" },
  { key: "dropped", label: "Dropped", color: "#F7796B" },
  { key: "planned", label: "Planned", color: "#FFCA4B" },
] as const;
export type Activity = { id: string; animeId: number; label: string; at: string; score?: number | null };
export const RATING_STEPS = Array.from({ length: 37 }, (_, index) => 1 + index * 0.25);
const stepKey = (score: number) => Math.round(score * 100);
/**
 * A list's totals and its ratings per step. `steps` are the bars (by default quarter points); `snap` moves a rating
 * onto its step first (by default none, so only exact steps count), e.g. snapScore for the member's rating system.
 */
export function summarize(library: Anime[], steps: readonly number[] = RATING_STEPS, snap: (score: number) => number | null = (score) => score) {
  const rated = library.filter((a) => a.score != null);
  const stepOf = new Map(rated.map((anime) => { const snapped = snap(anime.score!); return [anime, snapped == null ? null : stepKey(snapped)] as const; }));
  const at = (anime: Anime, score: number) => stepOf.get(anime) === stepKey(score);
  const watchMinutes = library.reduce((sum, anime) => sum + Math.max(0, anime.watched) * (anime.runtimeMinutes || 24), 0);
  return {
    total: library.length,
    episodes: library.reduce((sum, a) => sum + a.watched, 0),
    watchMinutes,
    average: rated.length ? rated.reduce((sum, a) => sum + a.score!, 0) / rated.length : null,
    rated: rated.length,
    statuses: statuses.map((status) => ({ ...status, count: library.filter((a) => a.status === status.key).length })),
    ratings: steps.map((score) => ({
      score,
      count: rated.filter((anime) => at(anime, score)).length,
      statuses: [
        ...statuses.map((status) => ({ key: status.key, label: status.label, color: status.color, count: rated.filter((anime) => at(anime, score) && anime.status === status.key).length })),
        { key: "unassigned", label: "No status", color: "#858A94", count: rated.filter((anime) => at(anime, score) && anime.status == null).length },
      ],
    })),
  };
}
/** How many rated titles sit at each end of the scale. A title with no score is not rated 5 or less; it is not rated. */
export function ratingBands(library: Anime[]) {
  const scores = library.flatMap((anime) => (anime.score == null ? [] : [anime.score]));
  return { atLeast8: scores.filter((score) => score >= 8).length, atMost5: scores.filter((score) => score <= 5).length };
}
export function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
/** One day of a member's activity: user_activity_daily's day points, the figure Anime Days shades. */
export type ActivityPoints = { key: string; points: number };
/** `weekCount` (52) Monday-first weeks ending this week, each day carrying its points; days after today are marked `future`. */
export function calendarWeeks(activity: ActivityPoints[], today = new Date(), weekCount = 52) {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(end);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weekCount - 1) * 7);
  const counts = new Map<string, number>();
  activity.forEach((day) => counts.set(day.key, (counts.get(day.key) ?? 0) + day.points));
  return Array.from({ length: weekCount }, (_, week) => Array.from({ length: 7 }, (_, day) => {
    const date = new Date(start);
    date.setDate(date.getDate() + week * 7 + day);
    const key = dayKey(date);
    return { key, label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }), count: counts.get(key) ?? 0, future: date > end };
  }));
}
/**
 * Active days and streaks over `days` (oldest first, future days left out): the current streak runs back from today,
 * or from yesterday while today has nothing yet.
 */
export function activityStreaks(days: { key: string; count: number }[], today = dayKey(new Date())) {
  let best = 0;
  let run = 0;
  for (const day of days) { run = day.count ? run + 1 : 0; best = Math.max(best, run); }
  let current = 0;
  let index = days.length - 1;
  if (index >= 0 && days[index].key === today && !days[index].count) index -= 1;
  for (; index >= 0 && days[index].count > 0; index -= 1) current += 1;
  return { active: days.filter((day) => day.count > 0).length, current, best };
}
