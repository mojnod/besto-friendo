/** Letterboxd-style stats for a recap period, worked out from rows the recap already loads. */

export type RecapTitle = { mal_id: number; title: string; cover: string | null; minutes: number; type: string | null; year: number | null };
/**
 * `estimated`: not a logged episode but a share of a title's episodes worked out from its watch dates.
 * It counts toward episodes, watch time and titles watched, and nowhere a real day is needed (streaks, weekdays).
 */
export type RecapEpisodeRow = { mal_id: number; watched_at: string; episode_from: number | null; episode_number: number | null; estimated?: boolean };
export type RecapEvent = { mal_id: number; event_type: string; new_score: number | null; created_at: string; watch_sequence?: number };
export type RecapMoment = { id: number; title: string; cover: string | null; at: string; score?: number; watchSequence?: number };

export type RecapExtras = {
  episodes: number;
  minutes: number;
  titlesWatched: number;
  longestStreak: number;
  busiestDay: { date: string; episodes: number } | null;
  /** Real episode logs by local date; imported estimates never create a diary day. */
  activityByDay: { date: string; episodes: number }[];
  /** Episodes per weekday, Monday first. */
  weekdays: number[];
  favoriteWeekday: number | null;
  firstFinished: RecapMoment | null;
  lastFinished: RecapMoment | null;
  lowestRated: RecapMoment | null;
  formats: { name: string; count: number }[];
  /** Finished titles that aired in the recap's own year. */
  newThisYear: number;
  finishedWithYear: number;
  decades: { name: string; count: number }[];
  reviews: number;
  rewatches: number;
};

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DEFAULT_EPISODE_MINUTES = 24;

/** "24 min per ep", "1 hr 35 min": MAL's duration text, as minutes per episode. */
export function durationMinutes(text: string | null | undefined) {
  const value = text ?? "";
  const minutes = (Number(value.match(/(\d+)\s*hr/i)?.[1]) || 0) * 60 + (Number(value.match(/(\d+)\s*min/i)?.[1]) || 0);
  return minutes > 0 ? minutes : DEFAULT_EPISODE_MINUTES;
}

/** A ranged diary row covers episode_from through episode_number. */
export function episodesInRow(row: RecapEpisodeRow) {
  const last = row.episode_number ?? 1;
  const first = row.episode_from ?? last;
  return Math.max(1, last - first + 1);
}

function localDay(value: string, timeZone: string) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(value));
}

export function computeRecapExtras(input: {
  year: number;
  timeZone: string;
  episodes: RecapEpisodeRow[];
  events: RecapEvent[];
  titles: Map<number, RecapTitle>;
  reviews: number;
  rewatches: number;
}): RecapExtras {
  const { episodes: rows, events, titles, timeZone } = input;
  let episodes = 0;
  let minutes = 0;
  const watched = new Set<number>();
  const byDay = new Map<string, number>();
  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  for (const row of rows) {
    const count = episodesInRow(row);
    episodes += count;
    minutes += count * (titles.get(row.mal_id)?.minutes ?? DEFAULT_EPISODE_MINUTES);
    watched.add(row.mal_id);
    if (row.estimated) continue;
    const day = localDay(row.watched_at, timeZone);
    byDay.set(day, (byDay.get(day) ?? 0) + count);
    const weekday = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
    weekdays[weekday] += count;
  }

  let busiestDay: RecapExtras["busiestDay"] = null;
  for (const [date, count] of byDay) if (!busiestDay || count > busiestDay.episodes || (count === busiestDay.episodes && date < busiestDay.date)) busiestDay = { date, episodes: count };
  const days = [...byDay.keys()].sort();
  let longestStreak = 0;
  let streak = 0;
  let previous = 0;
  for (const day of days) {
    const time = Date.parse(`${day}T00:00:00Z`);
    streak = time - previous === 86400000 ? streak + 1 : 1;
    previous = time;
    longestStreak = Math.max(longestStreak, streak);
  }
  const maxWeekday = Math.max(...weekdays);
  const favoriteWeekday = maxWeekday > 0 ? weekdays.indexOf(maxWeekday) : null;

  const moment = (event: RecapEvent, score?: number): RecapMoment | null => {
    const title = titles.get(Number(event.mal_id));
    return title ? { id: title.mal_id, title: title.title, cover: title.cover, at: event.created_at, ...(score != null ? { score } : {}), ...(event.watch_sequence != null ? { watchSequence: event.watch_sequence } : {}) } : null;
  };
  const finishedEvents = events.filter((event) => event.event_type === "completed").sort((a, b) => a.created_at.localeCompare(b.created_at) || (a.watch_sequence ?? 1) - (b.watch_sequence ?? 1) || Number(a.mal_id) - Number(b.mal_id));
  const finishedIds = [...new Set(finishedEvents.map((event) => Number(event.mal_id)))];
  const formats = new Map<string, number>();
  const decades = new Map<string, number>();
  let newThisYear = 0;
  let finishedWithYear = 0;
  for (const id of finishedIds) {
    const title = titles.get(id);
    if (!title) continue;
    const format = title.type || "Unknown";
    formats.set(format, (formats.get(format) ?? 0) + 1);
    if (title.year) {
      finishedWithYear++;
      if (title.year === input.year) newThisYear++;
      const decade = `${Math.floor(title.year / 10) * 10}s`;
      decades.set(decade, (decades.get(decade) ?? 0) + 1);
    }
  }

  // The latest score each title ended the period on.
  const latest = new Map<number, RecapEvent>();
  for (const event of [...events].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    if ((event.event_type !== "rated" && event.event_type !== "rating_updated") || event.new_score == null) continue;
    if (!latest.has(Number(event.mal_id))) latest.set(Number(event.mal_id), event);
  }
  let lowest: RecapEvent | null = null;
  for (const event of latest.values()) if (!lowest || Number(event.new_score) < Number(lowest.new_score)) lowest = event;

  const sorted = (map: Map<string, number>) => [...map].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return {
    episodes,
    minutes,
    titlesWatched: watched.size,
    longestStreak,
    busiestDay,
    activityByDay: days.map((date) => ({ date, episodes: byDay.get(date)! })),
    weekdays,
    favoriteWeekday,
    firstFinished: finishedEvents.length ? moment(finishedEvents[0]) : null,
    lastFinished: finishedEvents.length ? moment(finishedEvents[finishedEvents.length - 1]) : null,
    lowestRated: lowest && latest.size > 1 ? moment(lowest, Number(lowest.new_score)) : null,
    formats: sorted(formats),
    newThisYear,
    finishedWithYear,
    decades: sorted(decades).sort((a, b) => b.name.localeCompare(a.name)),
    reviews: input.reviews,
    rewatches: input.rewatches,
  };
}

/** 90 → "1h 30m", 3000 → "2d 2h". */
export function formatWatchTime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  if (hours < 1) return `${Math.round(minutes)}m`;
  if (hours < 24) return `${hours}h ${Math.round(minutes % 60)}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
