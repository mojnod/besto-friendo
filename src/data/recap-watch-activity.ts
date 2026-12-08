import { episodesInRow, type RecapEpisodeRow, type RecapEvent } from "./recap-extras";

export type LibraryDatedRow = {
  mal_id: number;
  status: string | null;
  score: number | null;
  watched_episodes: number | null;
  started_at: string | null;
  completed_at: string | null;
};

export type RecapWatchSession = Omit<LibraryDatedRow, "score"> & { seq: number; dropped_at: string | null; paused_at?: string | null; created_at?: string | null };
export type RecapWatchLog = RecapEpisodeRow & { activity_type: string; watch_session_seq?: number | null; created_at?: string | null };
const DAY = 86_400_000;
/** A watch finished this soon after the title was added, with no start date, was logged after the fact. */
const ADDED_FINISHED_MS = 15 * 60_000;
/** So were two or more finished within this window of each other with no start dates: nobody watches two shows in
 * ten minutes, so it is a library being filled in. */
const BATCH_MS = 10 * 60_000;
const BATCH_SIZE = 2;

/** A title added already finished: it has no watch dates, so the recap leaves it out and asks for them. */
export type RecapUndatedWatch = { mal_id: number; added_at: string };
/** A watch finished in the period, for milestones: how long it took (when its start is known) and how long it was. */
export type RecapFinish = { mal_id: number; start: string | null; finish: string; episodes: number };
const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/** Date edits/imports store calendar dates at UTC midnight; live timestamps use the profile timezone. */
const CALENDAR_DATE = /T00:00:00(?:\.0+)?(?:Z|\+00:00)$/;
function watchDay(value: string | null, timeZone: string): string | null {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  if (CALENDAR_DATE.test(value)) return value.slice(0, 10);
  return localDay(value, timeZone);
}

function localDay(value: string, timeZone: string) {
  let formatter = dayFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
    dayFormatters.set(timeZone, formatter);
  }
  return formatter.format(new Date(value));
}

const dayTime = (day: string) => Date.parse(`${day}T00:00:00Z`);
// A timestamp inside the profile's calendar day, for downstream date formatting (including UTC+14).
function dayTimestamp(day: string, timeZone: string) {
  const noon = dayTime(day) + DAY / 2;
  const local = localDay(new Date(noon).toISOString(), timeZone);
  return new Date(noon + dayTime(day) - dayTime(local)).toISOString();
}

/**
 * Watch dates decide period membership. Entry/rating timestamps never prove a watch.
 * Session numbers keep a current rewatch separate from an older, corrected first watch.
 * Real logs inside a session's calendar dates retain their daily detail. Without logs,
 * spread progress across the known interval; estimates never invent streaks or weekdays.
 */
export function watchActivityInPeriod(input: {
  library: readonly LibraryDatedRow[];
  sessions: readonly RecapWatchSession[];
  logs: readonly RecapWatchLog[];
  periodStart: string;
  periodEnd: string;
  timeZone: string;
  now?: number;
}) {
  const { timeZone } = input;
  const from = localDay(input.periodStart, timeZone);
  const until = localDay(input.periodEnd, timeZone);
  const today = localDay(new Date(input.now ?? Date.now()).toISOString(), timeZone);
  const last = today < until ? today : new Date(dayTime(until) - DAY).toISOString().slice(0, 10);
  const inside = (day: string | null): day is string => day !== null && day >= from && day < until && day <= today;
  const episodes: RecapEpisodeRow[] = [];
  const events: RecapEvent[] = [];
  const periodTitles = new Map<number, string>();
  const undated: RecapUndatedWatch[] = [];
  const finishes: RecapFinish[] = [];
  // The same estimates by day, for the activity timeline only: streaks, busiest days and weekdays stay with real logs.
  const estimatedDays = new Map<string, number>();
  let episodeLogs = 0;
  let rewatches = 0;
  const byTitle = new Map<number, RecapWatchSession[]>();
  for (const session of input.sessions) {
    const list = byTitle.get(session.mal_id) ?? [];
    list.push(session);
    byTitle.set(session.mal_id, list);
  }
  // The current library row is the editable authority for the newest session.
  for (const row of input.library) {
    const list = byTitle.get(row.mal_id) ?? [];
    const newest = list.reduce<RecapWatchSession | null>((best, session) => !best || session.seq > best.seq ? session : best, null);
    byTitle.set(row.mal_id, newest
      ? list.map((session) => session.seq === newest.seq ? { ...session, ...row } : session)
      : [{ ...row, seq: 1, dropped_at: null }]);
  }
  // Watching in the app records a start: logging an episode sets the title to Watching. A finished watch with no start
  // of its own was marked Completed after the fact (a library filled in, an old show ticked off), so its finish says
  // when that happened, not when it was watched. It is left out and asks for dates. A start stamped minutes before the
  // finish is the same status change. One episode marked finished on its own is the usual way to log a film, so a
  // single-episode title counts unless it was added already finished or marked with several others in one sitting.
  // A finished watch with no finish date at all falls back to when its last episode was ticked off.
  const lastLogged = new Map<number, string>();
  for (const log of input.logs) if (log.watched_at > (lastLogged.get(log.mal_id) ?? "")) lastLogged.set(log.mal_id, log.watched_at);
  const loose: { session: RecapWatchSession; endedAt: string; at: number; flagged: boolean; episodes: number }[] = [];
  for (const sessions of byTitle.values()) for (const session of sessions) {
    const newest = sessions.every((other) => other.seq <= session.seq);
    if (newest ? session.status !== "completed" : !session.completed_at) continue;
    const endedAt = session.completed_at ?? lastLogged.get(session.mal_id);
    if (!endedAt || CALENDAR_DATE.test(endedAt)) continue;
    const at = Date.parse(endedAt);
    if (!Number.isFinite(at)) continue;
    const startedAt = session.started_at;
    const instant = Boolean(watchDay(startedAt, timeZone)) && !CALENDAR_DATE.test(startedAt!) && Math.abs(at - Date.parse(startedAt!)) < ADDED_FINISHED_MS;
    if (watchDay(startedAt, timeZone) && !instant) continue;
    const added = Boolean(session.created_at) && Math.abs(at - Date.parse(session.created_at!)) < ADDED_FINISHED_MS;
    loose.push({ session, endedAt, at, flagged: instant || added, episodes: Math.round(Number(session.watched_episodes) || 0) });
  }
  const undatedSessions = new Map(loose.filter((entry) => entry.episodes > 1 || entry.flagged
    || loose.filter((other) => Math.abs(other.at - entry.at) < BATCH_MS).length >= BATCH_SIZE).map((entry) => [entry.session, entry.endedAt]));
  const logsBySession = new Map<string, RecapWatchLog[]>();
  for (const log of input.logs) {
    let sequence = log.watch_session_seq;
    if (sequence == null || (sequence === 1 && log.activity_type === "rewatch")) {
      const day = localDay(log.watched_at, timeZone);
      const matches = (byTitle.get(log.mal_id) ?? []).filter((session) => {
        const start = watchDay(session.started_at, timeZone);
        const end = watchDay(session.completed_at ?? session.dropped_at ?? session.paused_at ?? null, timeZone);
        return (start || end) && (!start || day >= start) && (!end || day <= end)
          && (log.activity_type !== "rewatch" || session.seq > 1);
      });
      // Do not assign an ambiguous legacy log to an arbitrary watch.
      if (matches.length > 1) continue;
      sequence = matches.length === 1 ? matches[0].seq : sequence ?? 1;
    }
    const key = `${log.mal_id}:${sequence}`;
    const rows = logsBySession.get(key) ?? [];
    rows.push(log);
    logsBySession.set(key, rows);
  }
  for (const sessions of byTitle.values()) for (const session of sessions) {
    if (session.status === "plan") continue;
    const start = watchDay(session.started_at, timeZone);
    const finish = watchDay(session.completed_at, timeZone);
    const dropped = watchDay(session.dropped_at, timeZone);
    const end = finish ?? dropped ?? watchDay(session.paused_at ?? null, timeZone);
    if (start && end && end < start) continue;
    // Left out of every recap; the period it would have landed in asks for the current watch's dates.
    const undatedAt = undatedSessions.get(session);
    if (undatedAt) {
      if (inside(watchDay(undatedAt, timeZone)) && sessions.every((other) => other.seq <= session.seq)) undated.push({ mal_id: session.mal_id, added_at: undatedAt });
      continue;
    }
    const remember = (day: string) => periodTitles.set(session.mal_id, dayTimestamp(day, timeZone));
    if (inside(finish)) finishes.push({ mal_id: session.mal_id, start, finish, episodes: Math.round(Number(session.watched_episodes) || 0) });
    for (const [event_type, day] of [["started_watching", start], ["completed", finish], ["dropped", dropped]] as const) {
      if (!inside(day)) continue;
      events.push({ mal_id: session.mal_id, event_type, new_score: null, created_at: dayTimestamp(day, timeZone), watch_sequence: session.seq });
      remember(day);
    }
    let realCount = 0;
    let estimatedCount = 0;
    let hasLegacyRewatch = false;
    // Cumulative rounding conserves the total across adjacent seasons/years, even for one episode.
    const spread = (total: number, firstDay: string, lastDay: string) => {
      const length = (dayTime(lastDay) - dayTime(firstDay)) / DAY + 1;
      const throughDay = lastDay < last ? lastDay : last;
      for (let day = firstDay > from ? firstDay : from; day <= throughDay; ) {
        const nextMonth = new Date(dayTime(day));
        nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 1);
        const monthEnd = new Date(nextMonth.getTime() - DAY).toISOString().slice(0, 10);
        const sliceEnd = monthEnd < throughDay ? monthEnd : throughDay;
        const before = (dayTime(day) - dayTime(firstDay)) / DAY;
        const through = (dayTime(sliceEnd) - dayTime(firstDay)) / DAY + 1;
        const count = Math.round(total * through / length) - Math.round(total * before / length);
        // Each day's share, rounded the same cumulative way, so a month's days add up to its slice.
        for (let offset = before; offset < through; offset++) {
          const share = Math.round(total * (offset + 1) / length) - Math.round(total * offset / length);
          const date = new Date(dayTime(firstDay) + offset * DAY).toISOString().slice(0, 10);
          if (share > 0) estimatedDays.set(date, (estimatedDays.get(date) ?? 0) + share);
        }
        if (count > 0) {
          estimatedCount += count;
          episodes.push({ mal_id: session.mal_id, watched_at: dayTimestamp(sliceEnd, timeZone), episode_from: 1, episode_number: count, estimated: true });
          remember(sliceEnd);
        }
        day = nextMonth.toISOString().slice(0, 10);
      }
    };
    const addedDay = session.created_at ? localDay(session.created_at, timeZone) : null;
    const caughtUpFrom = start && addedDay && start < addedDay ? start : null;
    const real = logsBySession.get(`${session.mal_id}:${session.seq}`) ?? [];
    for (const log of real) {
      if (session.seq > 1 && session.created_at && Date.parse(log.created_at ?? log.watched_at) < Date.parse(session.created_at)) continue;
      const day = localDay(log.watched_at, timeZone);
      if ((start && day < start) || (end && day > end)) continue;
      // Episodes 1 to N in one row, on a watch whose start date is before the title was added to the list, is the progress
      // the member caught up on when adding it ("I'm on episode 1155"), not a day's watching: spread it from the start.
      if (caughtUpFrom && caughtUpFrom < day && log.episode_from === 1 && (log.episode_number ?? 1) > 1) {
        realCount += episodesInRow(log);
        spread(episodesInRow(log), caughtUpFrom, day);
        continue;
      }
      if (!inside(day)) continue;
      episodes.push(log);
      realCount += episodesInRow(log);
      hasLegacyRewatch ||= log.activity_type === "rewatch";
      episodeLogs++;
      remember(day);
    }
    if (!realCount) {
      // Unknown starts belong to the finish day. A watch still in progress has no end to spread its episodes to:
      // stretching it to today put a years-long show like One Piece in every season. It counts by its logs and start.
      const firstDay = start ?? end;
      const lastDay = end ?? (session.status === "watching" ? null : firstDay);
      if (firstDay && lastDay && firstDay <= last && lastDay >= from && lastDay >= firstDay) {
        spread(Math.max(finish ? 1 : 0, Math.round(Number(session.watched_episodes) || 0)), firstDay, lastDay);
      }
    }
    if (hasLegacyRewatch || (session.seq > 1 && (inside(start) || inside(finish) || realCount > 0 || estimatedCount > 0))) rewatches++;
  }
  const rated = input.library.flatMap((row) => {
    const at = periodTitles.get(row.mal_id);
    const score = Number(row.score);
    return at && Number.isFinite(score) && score > 0
      ? [{ mal_id: row.mal_id, score: Math.min(10, Math.max(1, score)), at }]
      : [];
  });
  return { episodes, events, rated, titleIds: [...periodTitles.keys()], episodeLogs, rewatches, undated, finishes,
    estimatedDays: [...estimatedDays].sort(([a], [b]) => a.localeCompare(b)).map(([date, episodes]) => ({ date, episodes })) };
}
