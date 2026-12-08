import type { TasteInsights } from "./taste-insights";
import { formatWatchTime, WEEKDAYS } from "./recap-extras";

export type RecapShareKind = "summary" | "favorites" | "taste" | "takes" | "scorecard" | "milestones";
export type RecapShareFormat = "story" | "square";

/** Recap labels use recorded facts only, including for sparse and unfinished periods. */
export function recapStory(recap: TasteInsights, now = new Date()) {
  const period = recap.season
    ? `${recap.season[0].toUpperCase()}${recap.season.slice(1)} ${recap.year}`
    : String(recap.year);
  const genres = [...recap.genres].filter((row) => row.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const studios = [...recap.studios].filter((row) => row.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const favoriteDay = recap.extras.favoriteWeekday == null ? null : WEEKDAYS[recap.extras.favoriteWeekday] ?? null;
  const inProgress = now.getTime() >= Date.parse(recap.period_start) && now.getTime() < Date.parse(recap.period_end);
  const episodes = recap.extras.episodes;
  const lead = episodes > 0
    ? { value: episodes.toLocaleString(), label: episodes === 1 ? "episode watched" : "episodes watched" }
    : recap.completed > 0
      ? { value: recap.completed.toLocaleString(), label: recap.completed === 1 ? "title finished" : "titles finished" }
      : recap.ratings_logged > 0
        ? { value: recap.ratings_logged.toLocaleString(), label: recap.ratings_logged === 1 ? "rated title" : "rated titles" }
        : { value: (recap.started || recap.dropped).toLocaleString(), label: recap.started ? "titles started" : "titles dropped" };
  return {
    period, genres, studios, favoriteDay, inProgress, lead,
    hasActivity: [recap.started, recap.completed, recap.dropped, recap.episode_logs, recap.ratings_logged, episodes, recap.manga?.titles ?? 0].some((count) => count > 0),
    tasteHeadline: genres.length ? genres[0].name : "Genres",
    time: formatWatchTime(recap.extras.minutes),
    shareText: `My ${period} ${recap.season ? "Season Recap" : "Anime Year"} on Besto Friendo${inProgress ? " so far" : ""}: ${recap.completed} titles finished, ${episodes} episodes, ${formatWatchTime(recap.extras.minutes)} estimated watch time.${genres[0] ? ` Top genre: ${genres[0].name}.` : ""}`,
  };
}
