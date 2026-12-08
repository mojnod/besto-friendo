// Whether a show is upcoming, airing or finished. The database works it out (anime_mal.phase,
// refreshed every 15 minutes from scheduled episodes, AniList, dates and MAL's status, in that
// order) and the website reads the same column, so the app and the site always agree. No imports,
// so it runs under node --test.

export type AnimePhase = "upcoming" | "airing" | "finished" | null;

export type PhaseRow = {
  /** anime_mal.phase. Null is a real answer (every movie, and shows nothing can speak for), not missing data. */
  phase?: string | null;
  status?: string | null;
  start_date?: string | null;
  airing?: boolean | null;
};

/** "Premiering": upcoming and starting within this many days. Worked out at display time, not stored. */
export const PREMIERE_DAYS = 14;

/**
 * A row's phase. When the row carries `phase`, that is the answer, null included. Rows that do not
 * carry it (the website's catalog API before it sends the column, or a copy saved on the phone
 * before then) fall back to MAL's status, the way the app read it before.
 */
export function phaseOf(row: PhaseRow | null | undefined, now = Date.now()): AnimePhase {
  if (!row) return null;
  if (row.phase !== undefined) return row.phase === "upcoming" || row.phase === "airing" || row.phase === "finished" ? row.phase : null;
  if (row.status === "Currently Airing" || row.airing === true) return "airing";
  if (row.status === "Not yet aired") return "upcoming";
  if (row.status === "Finished Airing") return "finished";
  if (!row.status && startsLater(row.start_date, now)) return "upcoming";
  return null;
}

export const isAiring = (row: PhaseRow | null | undefined) => phaseOf(row) === "airing";

/**
 * Not out yet, so it cannot be watched or rated. An upcoming show, or a title with no phase (a movie)
 * whose MAL status or start date says it has not come out: a film has no airing phase, but it can
 * still be unreleased.
 */
export function isUnreleased(row: PhaseRow | null | undefined, now = Date.now()): boolean {
  if (!row) return false;
  const phase = phaseOf(row, now);
  if (phase) return phase === "upcoming";
  return row.status === "Not yet aired" || (!row.status || row.phase !== undefined ? startsLater(row.start_date, now) : false);
}

/** Upcoming, and starting within PREMIERE_DAYS. */
export function isPremiering(row: PhaseRow | null | undefined, now = Date.now()): boolean {
  if (phaseOf(row, now) !== "upcoming" || !row?.start_date) return false;
  const start = Date.parse(row.start_date);
  return Number.isFinite(start) && start - now <= PREMIERE_DAYS * 86_400_000;
}

function startsLater(startDate: string | null | undefined, now: number): boolean {
  const start = startDate ? Date.parse(startDate) : Number.NaN;
  return Number.isFinite(start) && start > now;
}
