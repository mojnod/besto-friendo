import type { MediaKind } from "../anime";
import { createKeyedCache, type KeyedCache } from "../keyed-cache";
import { gql } from "./client";
import { dayKey, type ActivityPoints } from "../profile-stats";

/**
 * A member's statistics as AniList works them out (the Stats tab of their AniList profile), for anime or manga. One
 * request per kind, kept for fifteen minutes by the client's read cache: AniList recomputes these only every so often,
 * so asking again sooner would spend its rate limit on the same answer.
 */

export type StatRow = { name: string; count: number; meanScore: number | null; amount: number };
export type PersonStat = { id: number; name: string; image: string | null; count: number; meanScore: number | null };

export type UserMediaStats = {
  kind: MediaKind;
  count: number;
  /** On a 1–10 scale, like the rest of the app. Null when nothing is rated. */
  meanScore: number | null;
  standardDeviation: number | null;
  /** Anime: minutes watched and episodes. Manga: chapters and volumes. */
  minutes: number;
  units: number;
  volumes: number;
  statuses: { status: string; count: number }[];
  formats: { name: string; count: number }[];
  /** Episode counts ("7-16") for anime, chapter counts for manga. */
  lengths: { name: string; count: number }[];
  releaseYears: { year: number; count: number }[];
  startYears: { year: number; count: number }[];
  countries: { name: string; count: number }[];
  genres: StatRow[];
  tags: StatRow[];
  studios: StatRow[];
  staff: PersonStat[];
  voiceActors: PersonStat[];
  /** Days with activity in roughly the last half year, the only window AniList keeps. */
  activity: ActivityPoints[];
};

type Counted = { count: number; meanScore?: number | null; minutesWatched?: number | null; chaptersRead?: number | null };
type PersonRow = Counted & { person?: { id: number; name?: { full?: string | null } | null; image?: { medium?: string | null } | null } | null };
type StatsRow = {
  count: number; meanScore: number; standardDeviation: number;
  minutesWatched?: number; episodesWatched?: number; chaptersRead?: number; volumesRead?: number;
  statuses?: ({ status: string; count: number } | null)[];
  formats?: ({ format: string; count: number } | null)[];
  lengths?: ({ length: string | null; count: number } | null)[];
  releaseYears?: ({ releaseYear: number | null; count: number } | null)[];
  startYears?: ({ startYear: number | null; count: number } | null)[];
  countries?: ({ country: string | null; count: number } | null)[];
  genres?: ((Counted & { genre: string }) | null)[];
  tags?: ((Counted & { tag?: { name: string } | null }) | null)[];
  studios?: ((Counted & { studio?: { name: string } | null }) | null)[];
  staff?: (PersonRow | null)[];
  voiceActors?: (PersonRow | null)[];
};

const COMMON = `count meanScore standardDeviation
  statuses(sort: COUNT_DESC) { status count }
  formats(sort: COUNT_DESC) { format count }
  lengths(sort: COUNT_DESC) { length count }
  releaseYears(sort: ID_DESC) { releaseYear count }
  startYears(sort: ID_DESC) { startYear count }
  countries(sort: COUNT_DESC) { country count }
  tags(sort: COUNT_DESC, limit: 12) { tag { name } count meanScore }
  staff(sort: COUNT_DESC, limit: 10) { person: staff { id name { full } image { medium } } count meanScore }`;

const BOTH_STATS = `query ($id: Int) { User(id: $id) {
  stats { activityHistory { date amount } }
  statistics {
    anime {
      ${COMMON} minutesWatched episodesWatched
      genres(sort: COUNT_DESC, limit: 12) { genre count meanScore minutesWatched }
      studios(sort: COUNT_DESC, limit: 10) { studio { name } count meanScore minutesWatched }
      voiceActors(sort: COUNT_DESC, limit: 10) { person: voiceActor { id name { full } image { medium } } count meanScore }
    }
    manga {
      ${COMMON} chaptersRead volumesRead
      genres(sort: COUNT_DESC, limit: 12) { genre count meanScore chaptersRead }
    }
  }
} }`;

const STATS_CACHE_MS = 15 * 60_000;

type ActivityHistoryRow = { date: number; amount: number } | null;
type BothStatsPayload = {
  animeRow: StatsRow | null;
  mangaRow: StatsRow | null;
  history: ActivityHistoryRow[];
  anime?: UserMediaStats;
  manga?: UserMediaStats;
};

let userStatsCache: KeyedCache<BothStatsPayload> | null = null;
function getUserStatsCache() {
  return (userStatsCache ??= createKeyedCache<BothStatsPayload>({
    name: "user-stats",
    version: 1,
    ttlMs: STATS_CACHE_MS,
    maxEntries: 12,
    persist: true,
  }));
}
const unconsumedSibling = new Map<string, Set<MediaKind>>();
const forcedInFlight = new Map<string, Promise<BothStatsPayload | null>>();

/** AniList keeps scores on a 100-point scale here whatever the member's own format; 0 means none. */
const tenScale = (value: number | null | undefined) => value && value > 0 ? Math.round(value) / 10 : null;
const rows = <T,>(list: (T | null)[] | undefined | null) => (list ?? []).filter((row): row is T => row != null);
const FORMATS: Record<string, string> = { TV: "TV", TV_SHORT: "TV Short", MOVIE: "Movie", SPECIAL: "Special", OVA: "OVA", ONA: "ONA", MUSIC: "Music", MANGA: "Manga", NOVEL: "Light Novel", ONE_SHOT: "One Shot" };
const COUNTRIES: Record<string, string> = { JP: "Japan", KR: "South Korea", CN: "China", TW: "Taiwan" };

function person(row: PersonRow): PersonStat | null {
  if (!row.person) return null;
  return { id: row.person.id, name: row.person.name?.full ?? "Unknown", image: row.person.image?.medium ?? null, count: row.count, meanScore: tenScale(row.meanScore) };
}

export function mapUserStats(kind: MediaKind, row: StatsRow, history: ({ date: number; amount: number } | null)[]): UserMediaStats {
  const amount = (item: Counted) => (kind === "manga" ? item.chaptersRead : item.minutesWatched) ?? 0;
  const stat = (name: string, item: Counted): StatRow => ({ name, count: item.count, meanScore: tenScale(item.meanScore), amount: amount(item) });
  return {
    kind,
    count: row.count,
    meanScore: tenScale(row.meanScore),
    standardDeviation: row.standardDeviation > 0 ? Math.round(row.standardDeviation) / 10 : null,
    minutes: row.minutesWatched ?? 0,
    units: (kind === "manga" ? row.chaptersRead : row.episodesWatched) ?? 0,
    volumes: row.volumesRead ?? 0,
    statuses: rows(row.statuses),
    formats: rows(row.formats).map((item) => ({ name: FORMATS[item.format] ?? item.format, count: item.count })),
    lengths: rows(row.lengths).filter((item) => item.length).map((item) => ({ name: item.length!, count: item.count })),
    releaseYears: rows(row.releaseYears).filter((item) => item.releaseYear).map((item) => ({ year: item.releaseYear!, count: item.count })),
    startYears: rows(row.startYears).filter((item) => item.startYear).map((item) => ({ year: item.startYear!, count: item.count })),
    countries: rows(row.countries).filter((item) => item.country).map((item) => ({ name: COUNTRIES[item.country!] ?? item.country!, count: item.count })),
    genres: rows(row.genres).map((item) => stat(item.genre, item)),
    tags: rows(row.tags).filter((item) => item.tag).map((item) => stat(item.tag!.name, item)),
    studios: rows(row.studios).filter((item) => item.studio).map((item) => stat(item.studio!.name, item)),
    staff: rows(row.staff).flatMap((item) => person(item) ?? []),
    voiceActors: rows(row.voiceActors).flatMap((item) => person(item) ?? []),
    activity: rows(history).map((item) => ({ key: dayKey(new Date(item.date * 1000)), points: item.amount })),
  };
}

class NotFound extends Error {}

async function downloadBothStats(userId: string, force: boolean): Promise<BothStatsPayload | null> {
  const data = await gql<{ User: { stats?: { activityHistory?: ActivityHistoryRow[] | null } | null; statistics?: { anime?: StatsRow | null; manga?: StatsRow | null } | null } | null }>(
    BOTH_STATS,
    { id: Number(userId) },
    { auth: false, cacheMs: force ? 0 : STATS_CACHE_MS, cacheTags: ["profile"] },
  );
  if (!data.User) return null;
  const animeRow = data.User.statistics?.anime ?? null;
  const mangaRow = data.User.statistics?.manga ?? null;
  const history = data.User.stats?.activityHistory ?? [];
  return {
    animeRow,
    mangaRow,
    history,
    ...(animeRow?.count ? { anime: mapUserStats("anime", animeRow, history) } : {}),
    ...(mangaRow?.count ? { manga: mapUserStats("manga", mangaRow, history) } : {}),
  };
}

/** The member's AniList statistics for anime or manga. Fetches both in one query and caches them together. */
export async function fetchUserStats(userId: string, kind: MediaKind, force = false): Promise<UserMediaStats | null> {
  const cache = getUserStatsCache();
  const saved = await cache.read(userId).catch(() => null);
  let payload: BothStatsPayload | null = null;
  if (saved && cache.isFresh(saved) && (!force || unconsumedSibling.get(userId)?.delete(kind))) {
    payload = saved.value;
  } else if (!force) {
    try {
      payload = await cache.load(userId, async () => {
        const next = await downloadBothStats(userId, false);
        if (!next) throw new NotFound();
        return next;
      });
    } catch (cause) {
      if (cause instanceof NotFound) return null;
      if (saved) payload = saved.value;
      else throw cause;
    }
  } else {
    let running = forcedInFlight.get(userId);
    if (!running) {
      const startedAt = Date.now();
      running = downloadBothStats(userId, true).then((next) => {
        if (next) {
          cache.write(userId, next, startedAt);
          unconsumedSibling.set(userId, new Set([kind === "anime" ? "manga" : "anime"]));
        }
        return next;
      }).finally(() => { if (forcedInFlight.get(userId) === running) forcedInFlight.delete(userId); });
      forcedInFlight.set(userId, running);
    } else {
      // A second forced call joining the same in-flight BOTH_STATS request is already consuming the sibling kind.
      unconsumedSibling.get(userId)?.delete(kind);
    }
    payload = await running;
  }
  if (!payload) return null;
  const precomputed = kind === "manga" ? payload.manga : payload.anime;
  if (precomputed) return precomputed;
  const row = kind === "manga" ? payload.mangaRow : payload.animeRow;
  if (!row) return null;
  // AniList works these out on its own schedule, so a list filled in recently reads as empty for a while. Then the
  // same figures come from the list itself; only the staff and voice actor rankings wait for AniList.
  if (!row.count) {
    const fromList = await statsFromList(userId, kind, force).catch(() => null);
    const resolved = mapUserStats(kind, fromList?.count ? fromList : row, payload.history);
    if (fromList?.count) cache.patch(userId, (current) => ({ ...current, [kind]: resolved }));
    return resolved;
  }
  return mapUserStats(kind, row, payload.history);
}

type ListEntry = {
  status: string; score: number; progress: number; progressVolumes: number | null;
  media: { format: string | null; duration: number | null; episodes: number | null; chapters: number | null; countryOfOrigin: string | null;
    startDate: { year: number | null } | null; genres: (string | null)[] | null; tags: ({ name: string; rank: number | null } | null)[] | null;
    studios: { nodes: ({ name: string } | null)[] } | null } | null;
  startedAt: { year: number | null } | null;
};
const LIST_QUERY = `query ($id: Int, $type: MediaType, $chunk: Int) { MediaListCollection(userId: $id, type: $type, chunk: $chunk, perChunk: 500) {
  hasNextChunk
  lists { entries { status score(format: POINT_100) progress progressVolumes startedAt { year }
    media { format duration episodes chapters countryOfOrigin startDate { year } genres tags { name rank } studios(isMain: true) { nodes { name } } } } }
} }`;
const LENGTHS = [[1, 1, "1"], [2, 6, "2-6"], [7, 16, "7-16"], [17, 28, "17-28"], [29, 55, "29-55"], [56, 100, "56-100"], [101, Infinity, "101+"]] as const;

/** The same shape AniList's statistics have, counted from the member's list. */
async function statsFromList(userId: string, kind: MediaKind, force: boolean): Promise<StatsRow> {
  const entries: ListEntry[] = [];
  for (let chunk = 1; chunk <= 10; chunk++) {
    const data = await gql<{ MediaListCollection: { hasNextChunk: boolean; lists: { entries: (ListEntry | null)[] }[] } | null }>(
      LIST_QUERY, { id: Number(userId), type: kind === "manga" ? "MANGA" : "ANIME", chunk }, { cacheMs: force ? 0 : STATS_CACHE_MS });
    for (const list of data.MediaListCollection?.lists ?? []) entries.push(...list.entries.filter((entry): entry is ListEntry => Boolean(entry?.media)));
    if (!data.MediaListCollection?.hasNextChunk) break;
  }
  const manga = kind === "manga";
  const tally = <K,>(map: Map<K, { count: number; scores: number[]; amount: number }>, key: K, score: number, amount: number) => {
    const item = map.get(key) ?? { count: 0, scores: [], amount: 0 };
    item.count++; item.amount += amount; if (score > 0) item.scores.push(score);
    map.set(key, item);
  };
  const mean = (scores: number[]) => scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0;
  const count = <K,>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);
  const statuses = new Map<string, number>(), formats = new Map<string, number>(), lengths = new Map<string, number>();
  const releaseYears = new Map<number, number>(), startYears = new Map<number, number>(), countries = new Map<string, number>();
  const genres = new Map<string, { count: number; scores: number[]; amount: number }>();
  const tags = new Map<string, { count: number; scores: number[]; amount: number }>();
  const studios = new Map<string, { count: number; scores: number[]; amount: number }>();
  const scores: number[] = [];
  let minutes = 0, units = 0, volumes = 0;
  for (const entry of entries) {
    const media = entry.media!;
    const progress = Math.max(0, entry.progress || 0);
    const amount = manga ? progress : progress * (media.duration ?? 0);
    units += progress; minutes += manga ? 0 : amount; volumes += entry.progressVolumes ?? 0;
    if (entry.score > 0) scores.push(entry.score);
    count(statuses, entry.status);
    if (media.format) count(formats, media.format);
    const total = manga ? media.chapters : media.episodes;
    const bucket = total ? LENGTHS.find(([low, high]) => total >= low && total <= high)?.[2] : null;
    if (bucket) count(lengths, bucket);
    if (media.startDate?.year) count(releaseYears, media.startDate.year);
    if (entry.startedAt?.year) count(startYears, entry.startedAt.year);
    if (media.countryOfOrigin) count(countries, media.countryOfOrigin);
    for (const genre of new Set(media.genres ?? [])) if (genre) tally(genres, genre, entry.score, amount);
    for (const tag of media.tags ?? []) if (tag && (tag.rank ?? 0) >= 60) tally(tags, tag.name, entry.score, amount);
    for (const studio of media.studios?.nodes ?? []) if (studio) tally(studios, studio.name, entry.score, amount);
  }
  const avg = mean(scores);
  const sd = scores.length > 1 ? Math.sqrt(scores.reduce((sum, value) => sum + (value - avg) ** 2, 0) / scores.length) : 0;
  const top = (map: Map<string, { count: number; scores: number[]; amount: number }>, limit: number) => [...map]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0])).slice(0, limit)
    .map(([name, item]) => ({ name, count: item.count, meanScore: mean(item.scores), [manga ? "chaptersRead" : "minutesWatched"]: item.amount }));
  const byCount = <K,>(map: Map<K, number>) => [...map].sort((a, b) => b[1] - a[1]);
  const byYear = (map: Map<number, number>) => [...map].sort((a, b) => b[0] - a[0]);
  return {
    count: entries.length, meanScore: avg, standardDeviation: sd,
    ...(manga ? { chaptersRead: units, volumesRead: volumes } : { minutesWatched: minutes, episodesWatched: units }),
    statuses: byCount(statuses).map(([status, value]) => ({ status, count: value })),
    formats: byCount(formats).map(([format, value]) => ({ format, count: value })),
    lengths: byCount(lengths).map(([length, value]) => ({ length, count: value })),
    releaseYears: byYear(releaseYears).map(([releaseYear, value]) => ({ releaseYear, count: value })),
    startYears: byYear(startYears).map(([startYear, value]) => ({ startYear, count: value })),
    countries: byCount(countries).map(([country, value]) => ({ country, count: value })),
    genres: top(genres, 12).map(({ name, ...rest }) => ({ genre: name, ...rest })),
    tags: top(tags, 12).map(({ name, ...rest }) => ({ tag: { name }, ...rest })),
    studios: manga ? [] : top(studios, 10).map(({ name, ...rest }) => ({ studio: { name }, ...rest })),
    staff: [], voiceActors: [],
  };
}
