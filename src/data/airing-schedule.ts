import { gql, type GqlOptions } from "./anilist/client";
import { MEDIA_CARD, mediaToAnime, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { currentUserId } from "./session";
import { getCachedQuickLogLibrary } from "./quick-log";
import { abortError, createKeyedCache } from "./keyed-cache";

/**
 * The week's airing schedule from AniList: every episode airing in the coming days, with the time as an absolute
 * instant so each member sees it in their own time zone.
 */
export type ScheduleEntry = {
  id: number;
  title: string;
  cover?: string;
  /** The episode that comes out then, when the schedule knows the count. */
  episode: number | null;
  total: number;
  /** ISO instant of the broadcast. */
  at: string;
  members: number;
  /** A guess from the last known weekly slot, not a source's answer. */
  projected: boolean;
  /** Already out: an earlier broadcast today, kept so Today is not empty late in the day. */
  aired?: boolean;
};

export type ScheduleDay = { key: string; label: string; items: ScheduleEntry[] };

/** How far ahead the schedule looks. Weekly shows have exactly one episode in this span. */
export const SCHEDULE_DAYS = 7;

type ScheduleRow = { episode: number; airingAt: number; media: MediaRow | null };
export const WEEKLY_FRESH_MS = 60 * 60_000;
const weekly = createKeyedCache<ScheduleRow[]>({ name: "weekly-airing", version: 1, ttlMs: WEEKLY_FRESH_MS, maxEntries: 2, persist: true });
export function forgetWeeklySchedules() { weekly.forget(); }

/** Local midnight at the start of `now`'s day: the schedule starts here, so Today keeps what already aired. */
export function startOfLocalDay(now = Date.now()): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * Entries from the start of today to a week ahead, soonest first; adult titles and rows without a title are left out.
 * Today's earlier broadcasts are kept and marked aired. The schedule used to start at this moment, so late in the day
 * the Today column was empty while the shows that aired that morning had vanished.
 */
export function buildSchedule(rows: readonly ScheduleRow[], now = Date.now()): ScheduleEntry[] {
  const from = startOfLocalDay(now);
  const until = now + SCHEDULE_DAYS * 86_400_000;
  const entries: ScheduleEntry[] = [];
  for (const row of rows) {
    const at = row.airingAt * 1000;
    if (!row.media || row.media.isAdult || at < from || at > until) continue;
    const anime = mediaToAnime(row.media);
    entries.push({ id: anime.id, title: anime.title, cover: anime.cover, episode: row.episode, total: anime.episodes, at: new Date(at).toISOString(), members: anime.popularity ?? 0, projected: false, ...(at <= now ? { aired: true } : {}) });
  }
  return entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || b.members - a.members || a.id - b.id);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Entries grouped by the member's own calendar day: "Today", "Tomorrow", then "Thu, Oct 16". Empty days are left out. */
export function groupByLocalDay(entries: readonly ScheduleEntry[], now = Date.now()): ScheduleDay[] {
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const days: ScheduleDay[] = [];
  const byKey = new Map<string, ScheduleDay>();
  for (const entry of entries) {
    const date = new Date(entry.at);
    const key = dayKey(date);
    let day = byKey.get(key);
    if (!day) {
      const label = key === dayKey(today) ? "Today" : key === dayKey(tomorrow) ? "Tomorrow" : `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;
      day = { key, label, items: [] };
      byKey.set(key, day);
      days.push(day);
    }
    day.items.push(entry);
  }
  return days;
}

/** The member's own wording of the clock time, 12 or 24 hour as their phone is set. */
export function localTime(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "Today 9:30 PM", "Tomorrow 9:30 PM" or "Thu 9:30 PM", in the member's own time zone; empty for no time. */
export function localDayTime(at: string | null | undefined, now = Date.now()): string {
  if (!at) return "";
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const key = dayKey(date);
  const day = key === dayKey(today) ? "Today" : key === dayKey(tomorrow) ? "Tomorrow" : WEEKDAYS[date.getDay()];
  return `${day} ${localTime(at)}`;
}

const SCHEDULE_FIELDS = `pageInfo { hasNextPage } airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) { episode airingAt media { ${MEDIA_CARD} } }`;
const scheduleBatch = (pages: readonly number[]) => `query ($from: Int, $to: Int) {
  ${pages.map((page) => `p${page}: Page(page: ${page}, perPage: 50) { ${SCHEDULE_FIELDS} }`).join("\n  ")}
}`;
const SCHEDULE_BATCH_QUERY = scheduleBatch([1, 2, 3, 4]);
const SCHEDULE_OVERFLOW_QUERY = scheduleBatch([5, 6, 7, 8]);

/** The schedule for the coming week (AniList's airing schedule), and which of its shows the signed-in member follows. */
export async function fetchWeeklySchedule(priority?: GqlOptions["priority"], force = false): Promise<{ entries: ScheduleEntry[]; followed: Map<number, "plan" | "watching"> }> {
  const now = Date.now();
  const from = Math.floor(startOfLocalDay(now) / 1000);
  const to = Math.floor((now + SCHEDULE_DAYS * 86_400_000) / 1000);
  const userId = currentUserId();
  const key = String(from);
  const cached = await weekly.read(key);
  const rows = !force && cached && weekly.isFresh(cached) ? cached.value : await weekly.load(key, () => downloadWeeklySchedule(from, to, priority, force)).catch((cause) => {
    if (!force && cached) return cached.value;
    throw cause;
  });
  if (userId !== currentUserId()) throw abortError();
  rememberMedia(rows.map((row) => row.media));
  const followed = new Map<number, "plan" | "watching">();
  for (const anime of (userId ? getCachedQuickLogLibrary(userId) : null) ?? []) {
    if (anime.status === "planned") followed.set(anime.id, "plan");
    else if (anime.status === "watching") followed.set(anime.id, "watching");
  }
  const entries = buildSchedule(rows, now);
  // The Up Next widget draws from what the app last loaded: only what is still to come.
  const upcoming = entries.filter((entry) => !entry.aired);
  void import("../widget/update").then(({ refreshUpNextWidget }) => refreshUpNextWidget(upcoming, followed, Boolean(userId))).catch(() => undefined);
  return { entries, followed };
}

type SchedulePage = { pageInfo: { hasNextPage: boolean }; airingSchedules: ScheduleRow[] };

async function downloadWeeklySchedule(from: number, to: number, priority: GqlOptions["priority"], force: boolean): Promise<ScheduleRow[]> {
  const options: GqlOptions = { priority, auth: false, cacheMs: force ? 0 : undefined, cacheTags: [] };
  const first = await gql<Record<string, SchedulePage | null | undefined>>(SCHEDULE_BATCH_QUERY, { from, to }, options);
  const rows = [1, 2, 3, 4].flatMap((page) => first[`p${page}`]?.airingSchedules ?? []);
  // A week is usually 150–250 episodes; fetch a second four-page batch only when p4 says more exist.
  if (first.p4?.pageInfo?.hasNextPage) {
    const rest = await gql<Record<string, SchedulePage | null | undefined>>(SCHEDULE_OVERFLOW_QUERY, { from, to }, options);
    rows.push(...[5, 6, 7, 8].flatMap((page) => rest[`p${page}`]?.airingSchedules ?? []));
  }
  return rows;
}
