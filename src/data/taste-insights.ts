import { auth } from "./auth";
import { type Anime } from "./anime";
import { bucketIndexForScoreIn } from "./rating-buckets";
import { computeRecapExtras, episodesInRow, type RecapExtras, type RecapTitle } from "./recap-extras";
import { watchActivityInPeriod, type LibraryDatedRow, type RecapFinish, type RecapWatchLog, type RecapWatchSession } from "./recap-watch-activity";
import { getCachedQuickLogLibrary, loadQuickLogLibrary, quickLogEntryDates } from "./quick-log";
import { fetchListActivity } from "./title-history";
import { fetchProfileReviews } from "./profile-reviews";

/**
 * A member's recap for a year or a season, worked out on the phone from their AniList list: the start and finish
 * dates on each entry, and the episodes their list activity logged in the period. Ratings are the scores on the list
 * now (AniList keeps no history of score changes).
 */
export type Season = "winter" | "spring" | "summer" | "fall";
export type TasteInsights = {
  year: number;
  season: Season | null;
  timezone: string;
  period_start: string;
  period_end: string;
  started: number;
  completed: number;
  dropped: number;
  episode_logs: number;
  /** Distinct rated titles watched in the period. */
  ratings_logged: number;
  average_logged_score: number | null;
  current_library_status: Record<string, number>;
  rating_distribution: Record<string, number>;
  genres: { name: string; count: number }[];
  studios: { name: string; count: number }[];
  top_rated: { mal_id: number; title: string; cover_image: string | null; score: number }[];
  persona_first: string | null;
  persona_last: string | null;
  activity_by_month: { key: string; label: string; episodes: number; ratings: number; started: number; completed: number; dropped: number }[];
  /** Worked out on the device: watch time from runtimes, streaks, weekdays, formats, firsts and lasts. */
  extras: RecapExtras;
  /** Every rated title watched in the period, highest first; top_rated is its first ten. */
  rated: { mal_id: number; title: string; cover_image: string | null; score: number }[];
  /** Every title with episodes in the period, most episodes first, rated or not. */
  watched: { mal_id: number; title: string; cover_image: string | null; episodes: number }[];
  /** Episodes spread across the days of watches known only from their dates; the timeline draws them lighter. */
  estimated_by_day: { date: string; episodes: number }[];
  /** Watches finished in the period, for milestones. */
  finishes: (RecapFinish & { title: string; cover_image: string | null })[];
  /** Titles marked finished in this period without watch dates (added already finished): left out until dated. */
  undated: { mal_id: number; title: string; cover_image: string | null; added_at: string }[];
  /** The same reading of the manga list, chapters in place of episodes. Null when no manga was read in the period. */
  manga: RecapManga | null;
};
export type RecapManga = {
  chapters: number;
  titles: number;
  finished: number;
  rated: number;
  average_score: number | null;
  /** Most chapters first. */
  read: { mal_id: number; title: string; cover_image: string | null; chapters: number; score: number | null }[];
};

const SEASON_START: Record<Season, number> = { winter: 0, spring: 3, summer: 6, fall: 9 };
const APP_STATUS: Record<string, string> = { watching: "watching", completed: "completed", dropped: "dropped", on_hold: "on_hold", planned: "plan_to_watch" };

function period(year: number, season: Season | null) {
  const first = season ? SEASON_START[season] : 0;
  const months = season ? 3 : 12;
  return { start: new Date(year, first, 1).toISOString(), end: new Date(year, first + months, 1).toISOString(), first, months };
}

async function memberLibrary(userId: string, own: boolean): Promise<Anime[]> {
  return getCachedQuickLogLibrary(userId) ?? loadQuickLogLibrary(userId, { persist: own });
}

/** The recap's top titles by when they aired: the member's five best-rated titles from that year, or that season. */
export async function getTopTitlesAired(year: number, season: Season | null, targetUserId?: string): Promise<TasteInsights["top_rated"]> {
  const userId = targetUserId ?? (await auth.getSession()).data.session?.user.id;
  if (!userId) return [];
  const library = await memberLibrary(userId, !targetUserId);
  return library.filter((anime) => anime.kind !== "manga" && anime.score != null && anime.year === year && (!season || anime.season?.toLowerCase() === season))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.id - b.id).slice(0, 5)
    .map((anime) => ({ mal_id: anime.id, title: anime.title, cover_image: anime.cover ?? null, score: anime.score ?? 0 }));
}

export async function getTasteInsights(year: number, season: Season | null, targetUserId?: string): Promise<TasteInsights> {
  const { data: { session } } = await auth.getSession();
  if (!targetUserId && !session) throw new Error("Sign in to see your recap.");
  const userId = targetUserId ?? session!.user.id;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const range = period(year, season);
  const [everything, activity, reviews] = await Promise.all([
    memberLibrary(userId, !targetUserId),
    fetchListActivity({ userId, since: Math.floor(Date.parse(range.start) / 1000) - 1, until: Math.floor(Date.parse(range.end) / 1000), maxPages: 20 }).catch(() => []),
    fetchProfileReviews(userId, 50).catch(() => []),
  ]);
  const anime = everything.filter((item) => item.kind !== "manga");
  const byId = new Map(anime.map((item) => [item.id, item]));
  const library: LibraryDatedRow[] = [];
  const sessions: RecapWatchSession[] = [];
  const status: Record<string, number> = {};
  for (const item of anime) {
    const dates = quickLogEntryDates(userId, item.id);
    const row: LibraryDatedRow = { mal_id: item.id, status: item.status ? APP_STATUS[item.status] ?? item.status : null, score: item.score ?? null, watched_episodes: item.watched ?? null, started_at: dates?.startedAt ?? null, completed_at: dates?.completedAt ?? null };
    library.push(row);
    // AniList keeps one set of dates per entry; earlier watches are only a count, so each entry is one session here.
    sessions.push({ mal_id: item.id, seq: (dates?.repeat ?? 0) + (dates?.rewatching ? 2 : 1), status: row.status, watched_episodes: row.watched_episodes, started_at: row.started_at, completed_at: row.completed_at, dropped_at: null });
    if (row.status) status[row.status] = (status[row.status] ?? 0) + 1;
  }
  const logs: RecapWatchLog[] = [];
  for (const { row, media } of activity) {
    if (!media || media.kind === "manga" || !row.status || !/episode/i.test(row.status)) continue;
    const numbers = (row.progress ?? "").split("-").map((part) => Number(part.trim())).filter((value) => Number.isInteger(value) && value > 0);
    const to = numbers.at(-1);
    if (to == null) continue;
    if (!byId.has(media.id)) byId.set(media.id, media);
    const at = new Date((row.createdAt ?? 0) * 1000).toISOString();
    logs.push({ mal_id: media.id, watched_at: at, created_at: at, episode_from: numbers.length > 1 ? numbers[0] : to, episode_number: to, activity_type: /^re(watch|read)/i.test(row.status) ? "rewatch" : "episode" });
  }
  const watched = watchActivityInPeriod({ library, sessions, logs, periodStart: range.start, periodEnd: range.end, timeZone: timezone });
  const { episodes, events, rated, titleIds } = watched;
  const titles = new Map<number, RecapTitle & { genres: string[]; studios: string[] }>();
  for (const id of new Set([...titleIds, ...watched.undated.map((row) => row.mal_id)])) {
    const item = byId.get(id);
    if (item) titles.set(id, { mal_id: id, title: item.title, cover: item.cover ?? null, minutes: item.runtimeMinutes || 24, type: item.type ?? null, year: item.year ?? null, genres: item.genres ?? [], studios: item.studios ?? [] });
  }
  const monthActivity = new Map<string, TasteInsights["activity_by_month"][number]>();
  for (let index = 0; index < range.months; index++) {
    const date = new Date(Date.UTC(year, range.first + index, 15));
    const key = `${year}-${String(range.first + index + 1).padStart(2, "0")}`;
    monthActivity.set(key, { key, label: new Intl.DateTimeFormat("en", { month: "short", timeZone: timezone }).format(date), episodes: 0, ratings: 0, started: 0, completed: 0, dropped: 0 });
  }
  const monthKey = (value: string) => {
    const parts = new Intl.DateTimeFormat("en", { year: "numeric", month: "2-digit", timeZone: timezone }).formatToParts(new Date(value));
    const y = parts.find((part) => part.type === "year")?.value;
    const m = parts.find((part) => part.type === "month")?.value;
    return y && m ? `${y}-${m}` : "";
  };
  for (const event of events) {
    const month = monthActivity.get(monthKey(event.created_at));
    if (!month) continue;
    if (event.event_type === "started_watching") month.started += 1;
    else if (event.event_type === "completed") month.completed += 1;
    else if (event.event_type === "dropped") month.dropped += 1;
  }
  for (const rating of rated) { const month = monthActivity.get(monthKey(rating.at)); if (month) month.ratings++; }
  for (const episode of episodes) {
    const month = monthActivity.get(monthKey(episode.watched_at));
    if (month) month.episodes += episodesInRow({ ...episode, mal_id: Number(episode.mal_id) });
  }
  const distribution: Record<string, number> = {};
  for (const { score } of rated) {
    const bar = String(1 + (bucketIndexForScoreIn(score, 19) ?? 0) / 2);
    distribution[bar] = (distribution[bar] ?? 0) + 1;
  }
  const reviewCount = reviews.filter((review) => review.createdAt >= range.start && review.createdAt < range.end).length;
  const extras = computeRecapExtras({
    year, timeZone: timezone, titles, episodes,
    events: [...events, ...rated.map((row) => ({ mal_id: row.mal_id, event_type: "rated", new_score: row.score, created_at: row.at }))],
    reviews: reviewCount, rewatches: watched.rewatches,
  });
  const ratedTitles = rated.filter((row) => titles.has(row.mal_id))
    .map((row) => ({ mal_id: row.mal_id, title: titles.get(row.mal_id)!.title, cover_image: titles.get(row.mal_id)!.cover, score: row.score }))
    .sort((a, b) => b.score - a.score || a.mal_id - b.mal_id);
  const episodesByTitle = new Map<number, number>();
  for (const episode of episodes) episodesByTitle.set(Number(episode.mal_id), (episodesByTitle.get(Number(episode.mal_id)) ?? 0) + episodesInRow({ ...episode, mal_id: Number(episode.mal_id) }));
  const watchedTitles = [...episodesByTitle].filter(([id, count]) => count > 0 && titles.has(id))
    .map(([id, count]) => ({ mal_id: id, title: titles.get(id)!.title, cover_image: titles.get(id)!.cover, episodes: count }))
    .sort((a, b) => b.episodes - a.episodes || a.mal_id - b.mal_id);
  const breakdown = (key: "genres" | "studios", limit: number) => {
    const counts = new Map<string, number>();
    for (const id of titleIds) for (const name of new Set(titles.get(id)?.[key] ?? [])) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
  };
  return {
    year, season, timezone, period_start: range.start, period_end: range.end,
    current_library_status: status, persona_first: null, persona_last: null,
    started: events.filter((row) => row.event_type === "started_watching").length,
    completed: events.filter((row) => row.event_type === "completed").length,
    dropped: events.filter((row) => row.event_type === "dropped").length,
    episode_logs: watched.episodeLogs,
    ratings_logged: rated.length,
    average_logged_score: rated.length ? rated.reduce((sum, row) => sum + row.score, 0) / rated.length : null,
    top_rated: ratedTitles.slice(0, 10), rated: ratedTitles, watched: watchedTitles, genres: breakdown("genres", 5), studios: breakdown("studios", 4),
    rating_distribution: distribution, activity_by_month: [...monthActivity.values()], extras,
    estimated_by_day: watched.estimatedDays,
    finishes: watched.finishes.filter((row) => titles.has(row.mal_id)).map((row) => ({ ...row, title: titles.get(row.mal_id)!.title, cover_image: titles.get(row.mal_id)!.cover })),
    manga: mangaInPeriod(userId, everything.filter((item) => item.kind === "manga"), activity, range, timezone),
    undated: watched.undated.filter((row) => titles.has(row.mal_id)).sort((a, b) => b.added_at.localeCompare(a.added_at))
      .map((row) => ({ ...row, title: titles.get(row.mal_id)!.title, cover_image: titles.get(row.mal_id)!.cover })),
  };
}

/** The manga half of the recap: the same watch-date rules, with read-chapter activity as the logs. */
function mangaInPeriod(userId: string, manga: Anime[], activity: Awaited<ReturnType<typeof fetchListActivity>>, range: ReturnType<typeof period>, timeZone: string): RecapManga | null {
  const byId = new Map(manga.map((item) => [item.id, item]));
  const library: LibraryDatedRow[] = [];
  const sessions: RecapWatchSession[] = [];
  for (const item of manga) {
    const dates = quickLogEntryDates(userId, item.id);
    const row: LibraryDatedRow = { mal_id: item.id, status: item.status ? APP_STATUS[item.status] ?? item.status : null, score: item.score ?? null, watched_episodes: item.watched ?? null, started_at: dates?.startedAt ?? null, completed_at: dates?.completedAt ?? null };
    library.push(row);
    sessions.push({ mal_id: item.id, seq: (dates?.repeat ?? 0) + (dates?.rewatching ? 2 : 1), status: row.status, watched_episodes: row.watched_episodes, started_at: row.started_at, completed_at: row.completed_at, dropped_at: null });
  }
  const logs: RecapWatchLog[] = [];
  for (const { row, media } of activity) {
    if (!media || media.kind !== "manga" || !row.status || !/chapter/i.test(row.status)) continue;
    const numbers = (row.progress ?? "").split("-").map((part) => Number(part.trim())).filter((value) => Number.isInteger(value) && value > 0);
    const to = numbers.at(-1);
    if (to == null) continue;
    if (!byId.has(media.id)) byId.set(media.id, media);
    const at = new Date((row.createdAt ?? 0) * 1000).toISOString();
    logs.push({ mal_id: media.id, watched_at: at, created_at: at, episode_from: numbers.length > 1 ? numbers[0] : to, episode_number: to, activity_type: /^re(watch|read)/i.test(row.status) ? "rewatch" : "episode" });
  }
  const read = watchActivityInPeriod({ library, sessions, logs, periodStart: range.start, periodEnd: range.end, timeZone });
  const chaptersByTitle = new Map<number, number>();
  for (const row of read.episodes) chaptersByTitle.set(Number(row.mal_id), (chaptersByTitle.get(Number(row.mal_id)) ?? 0) + episodesInRow({ ...row, mal_id: Number(row.mal_id) }));
  const titleIds = new Set([...read.titleIds, ...chaptersByTitle.keys()]);
  if (!titleIds.size) return null;
  const scores = read.rated.map((row) => row.score);
  const rows = [...titleIds].flatMap((id) => {
    const item = byId.get(id);
    return item ? [{ mal_id: id, title: item.title, cover_image: item.cover ?? null, chapters: chaptersByTitle.get(id) ?? 0, score: read.rated.find((row) => row.mal_id === id)?.score ?? null }] : [];
  }).sort((a, b) => b.chapters - a.chapters || (b.score ?? 0) - (a.score ?? 0) || a.mal_id - b.mal_id);
  return {
    chapters: rows.reduce((sum, row) => sum + row.chapters, 0),
    titles: rows.length,
    finished: read.events.filter((row) => row.event_type === "completed").length,
    rated: scores.length,
    average_score: scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : null,
    read: rows,
  };
}
