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
export function summarize(library: Anime[]) {
  const rated = library.filter((a) => a.score != null);
  const watchMinutes = library.reduce((sum, anime) => sum + Math.max(0, anime.watched) * (anime.runtimeMinutes || 24), 0);
  return {
    total: library.length,
    episodes: library.reduce((sum, a) => sum + a.watched, 0),
    watchMinutes,
    average: rated.length ? rated.reduce((sum, a) => sum + a.score!, 0) / rated.length : null,
    rated: rated.length,
    statuses: statuses.map((status) => ({ ...status, count: library.filter((a) => a.status === status.key).length })),
    ratings: RATING_STEPS.map((score) => ({
      score,
      count: rated.filter((anime) => anime.score === score).length,
      statuses: [
        ...statuses.map((status) => ({ key: status.key, label: status.label, color: status.color, count: rated.filter((anime) => anime.score === score && anime.status === status.key).length })),
        { key: "unassigned", label: "No status", color: "#858A94", count: rated.filter((anime) => anime.score === score && anime.status == null).length },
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
