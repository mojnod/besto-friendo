import { type Anime } from "./anime";
import { AniListError, gql } from "./anilist/client";
import { fetchFollowing, fetchFollowingIds, type FeedUser } from "./anilist/activity";
import { appStatus, entryScore, type AniListStatus } from "./anilist/library";
import { mediaToAnime, type MediaRow } from "./anilist/media";
import { computeBestoProfile, computeCompatibility, prepareCompatibility, type BestoType, type CompatibilityInput } from "./besto-type/engine";
import { readDeviceCache, writeDeviceCache } from "./device-cache";
import { libraryStatus } from "./quick-log";

/**
 * People like you, found with no server. AniList has no "similar users" query and no way to search members except by
 * name, so this samples people likely to share your taste and scores each one on the phone with the same
 * compatibility maths a profile shows:
 *
 * - people who recently finished and rated highly a title you rated highly, the less popular titles first (sharing
 *   an obscure favourite says more than sharing Attack on Titan);
 * - people followed by the people you follow.
 *
 * It finds the best matches among the people it checked, never the best on all of AniList. Each check reads one
 * member's whole list in one request, and the scan leaves gaps between them so the rest of the app keeps most of
 * AniList's 30-a-minute allowance. Results stay on the phone; a later scan skips people already checked.
 */

export type SimilarPerson = { userId: string; username: string; avatarUrl: string | null; percent: number; shared: number; typeName: string | null };
export type SimilarScan = { people: SimilarPerson[]; checked: string[]; at: number };
export type SimilarProgress = { people: SimilarPerson[]; checked: number; total: number };

/** A saved scan younger than this is shown as it is; pulling to refresh scans again sooner. */
export const SIMILAR_FRESH_MS = 3 * 24 * 60 * 60 * 1000;
/** People checked per scan. */
export const SIMILAR_SCAN_SIZE = 24;
/** Below this many titles both rated, a high percentage is mostly luck. */
export const SIMILAR_MIN_SHARED = 10;
export const SIMILAR_SHOWN = 10;
const SEED_COUNT = 6;
const KEEP_CHECKED = 400;
const KEEP_PEOPLE = 30;
const CHECKPOINT_INTERVAL = 4;
/** Users fetched per aliased GraphQL request: 24 candidates take 12 lightweight requests instead of 24. */
export const SIMILAR_BATCH_SIZE = 2;
/** Between two batched reads, leaving most of AniList's 30-a-minute allowance for taps. */
const SCAN_GAP_MS = 1_000;
const BATCH_TIMEOUT_MS = 12_000;
const SINGLE_TIMEOUT_MS = 15_000;

const cacheKey = (userId: string) => `similar-people:v1:${userId}`;

export function readSimilarScan(userId: string): Promise<SimilarScan | null> {
  return readDeviceCache<SimilarScan>(cacheKey(userId));
}

/** A scan that never finished (at 0) is never fresh, so the next visit carries on with it. */
export const similarScanFresh = (scan: SimilarScan | null, now = Date.now()) => Boolean(scan && scan.at > 0 && now >= scan.at && now - scan.at < SIMILAR_FRESH_MS);

/**
 * The titles to look for fellow fans of: what you rated highest, then the least popular of those, anime or manga.
 */
export function pickSeeds(titles: Pick<Anime, "id" | "score" | "favorite" | "popularity">[], count = SEED_COUNT): number[] {
  const rated = titles.filter((title) => (title.score ?? 0) >= 8 || title.favorite)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)))
    .slice(0, count * 3);
  return rated.sort((a, b) => (a.popularity ?? Number.MAX_SAFE_INTEGER) - (b.popularity ?? Number.MAX_SAFE_INTEGER)).slice(0, count).map((title) => title.id);
}

type RaterRow = { score: number | null; user: { id: number; name: string; avatar?: { large?: string | null; medium?: string | null } | null } | null } | null;

/** Recent fans of each seed title, in one request: people who finished it and scored it 8 or more. */
async function fansOf(seeds: number[], signal?: AbortSignal): Promise<FeedUser[][]> {
  if (!seeds.length) return [];
  const fields = seeds.map((id, index) => `s${index}: Page(perPage: 25) { mediaList(mediaId: ${Number(id)}, status: COMPLETED, sort: [UPDATED_TIME_DESC]) { score(format: POINT_10_DECIMAL) user { id name avatar { large medium } } } }`);
  const data = await gql<Record<string, { mediaList: RaterRow[] | null } | null>>(`query { ${fields.join(" ")} }`, {}, { signal, cacheMs: 0, priority: "background" });
  return seeds.map((_, index) => (data[`s${index}`]?.mediaList ?? []).flatMap((row) => row?.user && (row.score ?? 0) >= 8
    ? [{ id: String(row.user.id), name: row.user.name, avatar: row.user.avatar?.large ?? row.user.avatar?.medium ?? null }] : []));
}

/**
 * Who to check, best leads first: people who are fans of more than one of your seed titles, then fans and
 * friends-of-friends taken in turn. You, the people you already follow and anyone in `skip` are left out.
 */
export function rankCandidates(fans: FeedUser[][], friendsOfFriends: FeedUser[], exclude: Set<string>, limit = SIMILAR_SCAN_SIZE): FeedUser[] {
  const hits = new Map<string, { user: FeedUser; count: number; order: number }>();
  let order = 0;
  for (const list of fans) for (const user of list) {
    if (exclude.has(user.id)) continue;
    const held = hits.get(user.id);
    if (held) held.count += 1;
    else hits.set(user.id, { user, count: 1, order: order++ });
  }
  const multi = [...hits.values()].filter((hit) => hit.count > 1).sort((a, b) => b.count - a.count || a.order - b.order).map((hit) => hit.user);
  const single = [...hits.values()].filter((hit) => hit.count === 1).sort((a, b) => a.order - b.order).map((hit) => hit.user);
  const seen = new Set(multi.map((user) => user.id));
  const out = [...multi];
  const friends = friendsOfFriends.filter((user) => !exclude.has(user.id) && !hits.has(user.id));
  for (let index = 0; out.length < limit && (index < single.length || index < friends.length); index++) {
    for (const user of [single[index], friends[index]]) {
      if (user && !seen.has(user.id) && out.length < limit) { seen.add(user.id); out.push(user); }
    }
  }
  return out.slice(0, limit);
}

const LEAN_MEDIA = `id type format status episodes chapters genres meanScore popularity seasonYear startDate { year } tags { name rank }`;
const LEAN_ENTRY = `mediaId status score(format: POINT_10_DECIMAL) progress repeat media { ${LEAN_MEDIA} }`;
const COLLECTION_FOR = (userIdExpr: string, type: "ANIME" | "MANGA") => `MediaListCollection(userId: ${userIdExpr}, type: ${type}, perChunk: 500, chunk: 1, forceSingleCompletedList: true) { lists { isCustomList entries { ${LEAN_ENTRY} } } }`;
const FAVOURITES_FOR = (userIdExpr: string) => `User(id: ${userIdExpr}) { favourites { anime(perPage: 25) { nodes { id } } manga(perPage: 25) { nodes { id } } } }`;
const TASTE_LIST_QUERY = `query ($userId: Int) {
  anime: ${COLLECTION_FOR("$userId", "ANIME")}
  manga: ${COLLECTION_FOR("$userId", "MANGA")}
  ${FAVOURITES_FOR("$userId")}
}`;

type LeanEntry = { mediaId: number; status: AniListStatus | null; score: number | null; progress: number | null; repeat: number | null; media: MediaRow | null } | null;
type LeanCollection = { lists: ({ isCustomList: boolean; entries: LeanEntry[] | null } | null)[] | null } | null;
type TasteListData = { anime: LeanCollection; manga: LeanCollection; User: { favourites: { anime: { nodes: { id: number }[] } | null; manga: { nodes: { id: number }[] } | null } | null } | null };

/** First page of who several members follow, fetched together in one aliased request. */
async function followingOfMany(userIds: string[], signal?: AbortSignal): Promise<FeedUser[]> {
  if (!userIds.length) return [];
  const fields = userIds.map((id, index) => `f${index}: Page(page: 1, perPage: 50) { following(userId: ${Number(id)}) { id name avatar { large medium } } }`);
  const data = await gql<Record<string, { following: ({ id: number; name: string; avatar?: { large?: string | null; medium?: string | null } | null } | null)[] | null } | null>>(
    `query { ${fields.join(" ")} }`,
    {},
    { signal, cacheMs: 0, priority: "background" },
  );
  return userIds.flatMap((_, index) => (data[`f${index}`]?.following ?? []).flatMap((row) => row
    ? [{ id: String(row.id), name: row.name, avatar: row.avatar?.large ?? row.avatar?.medium ?? null }] : []));
}

/** Several members' taste lists in one aliased request (partial alias failures still return the rest). */
async function fetchTasteLists(userIds: string[], signal?: AbortSignal): Promise<Map<string, Anime[]>> {
  const result = new Map<string, Anime[]>();
  if (!userIds.length) return result;
  const fields = userIds.map((id, index) => {
    const uid = String(Number(id));
    return `a${index}: ${COLLECTION_FOR(uid, "ANIME")} m${index}: ${COLLECTION_FOR(uid, "MANGA")} u${index}: ${FAVOURITES_FOR(uid)}`;
  });
  const data = await gql<Record<string, unknown>>(
    `query { ${fields.join(" ")} }`,
    {},
    { signal, keep: false, priority: "background", timeoutMs: BATCH_TIMEOUT_MS },
  );
  for (const [index, id] of userIds.entries()) {
    const anime = (data[`a${index}`] ?? null) as LeanCollection;
    const manga = (data[`m${index}`] ?? null) as LeanCollection;
    const User = (data[`u${index}`] ?? null) as TasteListData["User"];
    if (!anime && !manga) continue;
    result.set(id, tasteListFrom({ anime, manga, User }));
  }
  return result;
}

/** What compatibility needs from one member's lists: their first 500 anime and 500 manga, in one request. */
export function tasteListFrom(data: TasteListData): Anime[] {
  const favourites = new Set([...(data.User?.favourites?.anime?.nodes ?? []), ...(data.User?.favourites?.manga?.nodes ?? [])].map((node) => node.id));
  const byMedia = new Map<number, Anime>();
  for (const collection of [data.anime, data.manga]) {
    for (const list of collection?.lists ?? []) {
      for (const entry of list?.entries ?? []) {
        if (!entry?.media || (byMedia.has(entry.mediaId) && list?.isCustomList)) continue;
        const title = mediaToAnime(entry.media);
        const status = appStatus(entry.status);
        byMedia.set(entry.mediaId, {
          ...title, score: entryScore(entry.score), status: libraryStatus(status), favorite: favourites.has(entry.mediaId),
          watched: status === "completed" && title.episodes > 0 ? title.episodes : entry.progress ?? 0, rewatches: entry.repeat ?? 0,
        });
      }
    }
  }
  return [...byMedia.values()];
}

function scorePersonWith(user: FeedUser, me: CompatibilityInput, theirTitles: Anime[]): SimilarPerson | null {
  if (!theirTitles.length) return null;
  const profile = computeBestoProfile(theirTitles);
  const theirType = profile.overall.confidence === "none" ? null : profile.overall;
  const match = computeCompatibility(me, { titles: theirTitles, type: theirType });
  const shared = match.factors.ratings?.shared ?? 0;
  if (shared < SIMILAR_MIN_SHARED) return null;
  return {
    userId: user.id, username: user.name, avatarUrl: user.avatar, percent: match.percent, shared,
    typeName: theirType ? `${theirType.primary.short} × ${theirType.secondary.short}` : null,
  };
}

/** One person's match, or null when the two of you have rated too few titles in common to say. */
export function scorePerson(user: FeedUser, myTitles: Anime[], myType: BestoType | null, theirTitles: Anime[]): SimilarPerson | null {
  return scorePersonWith(user, { titles: myTitles, type: myType }, theirTitles);
}

const byMatch = (a: SimilarPerson, b: SimilarPerson) => b.percent - a.percent || b.shared - a.shared;

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

type ScanDeps = {
  fans: typeof fansOf;
  following: (userId: string, page?: number, signal?: AbortSignal) => Promise<{ users: FeedUser[] }>;
  followingMany?: (userIds: string[], signal?: AbortSignal) => Promise<FeedUser[]>;
  followingIds: (userId: string, signal?: AbortSignal) => Promise<string[]>;
  tasteList: (userId: string, signal?: AbortSignal) => Promise<Anime[]>;
  tasteLists?: (userIds: string[], signal?: AbortSignal) => Promise<Map<string, Anime[]>>;
  read: (userId: string) => Promise<SimilarScan | null>;
  write: (userId: string, scan: SimilarScan) => void;
  wait: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
  random: () => number;
};

const liveDeps: ScanDeps = {
  fans: fansOf,
  following: (id, page, signal) => fetchFollowing(id, page, signal, "background"),
  followingMany: followingOfMany,
  followingIds: (id, signal) => fetchFollowingIds(id, signal, "background"),
  tasteList: async (userId, signal) => tasteListFrom(await gql<TasteListData>(TASTE_LIST_QUERY, { userId: Number(userId) }, { signal, keep: false, priority: "background", timeoutMs: SINGLE_TIMEOUT_MS })),
  tasteLists: fetchTasteLists,
  read: readSimilarScan,
  write: (userId, scan) => writeDeviceCache(cacheKey(userId), scan),
  wait: sleep,
  now: Date.now,
  random: Math.random,
};

/**
 * Checks a fresh batch of people and merges them into the saved matches. Partial results are reported as they come
 * and saved even when the scan is stopped part-way (leaving Search).
 */
export async function scanSimilarPeople({ userId, myTitles, myType, onProgress, signal, deps = liveDeps }: {
  userId: string; myTitles: Anime[]; myType: BestoType | null;
  onProgress?: (progress: SimilarProgress) => void; signal?: AbortSignal; deps?: ScanDeps;
}): Promise<SimilarScan> {
  const prior = await deps.read(userId).catch(() => null);
  if (signal?.aborted) return prior ?? { people: [], checked: [], at: 0 };
  // Fetch followed IDs and seed-title fans in parallel instead of waiting for one before starting the other.
  const [followed, fans] = await Promise.all([
    deps.followingIds(userId, signal).catch(() => [] as string[]),
    deps.fans(pickSeeds(myTitles), signal).catch(() => [] as FeedUser[][]),
  ]);
  if (signal?.aborted) return prior ?? { people: [], checked: [], at: 0 };
  const exclude = new Set([userId, ...followed, ...(prior?.checked ?? [])]);
  // Friends of friends: page one of who three of the people you follow follow, fetched in one aliased request.
  const sample = [...followed].sort(() => deps.random() - 0.5).slice(0, 3);
  const friendsOfFriends = sample.length === 0 ? [] : deps.followingMany
    ? await deps.followingMany(sample, signal).catch(() => [] as FeedUser[])
    : (await Promise.all(sample.map((id) => deps.following(id, 1, signal).then((page) => page.users).catch(() => [] as FeedUser[])))).flat();
  if (signal?.aborted) return prior ?? { people: [], checked: [], at: 0 };
  const candidates = rankCandidates(fans, friendsOfFriends, exclude);

  const preparedMe = prepareCompatibility({ titles: myTitles, type: myType });
  const found = new Map((prior?.people ?? []).filter((person) => !followed.includes(person.userId)).map((person) => [person.userId, person]));
  const checked: string[] = [];
  const report = () => onProgress?.({ people: [...found.values()].sort(byMatch).slice(0, SIMILAR_SHOWN), checked: checked.length, total: candidates.length });
  const buildScan = (at: number): SimilarScan => ({
    people: [...found.values()].sort(byMatch).slice(0, KEEP_PEOPLE),
    checked: [...checked, ...(prior?.checked ?? [])].slice(0, KEEP_CHECKED),
    at,
  });
  report();
  const batchSize = deps.tasteLists ? SIMILAR_BATCH_SIZE : 1;
  let lastCheckpoint = 0;
  for (let start = 0; start < candidates.length; start += batchSize) {
    if (signal?.aborted) break;
    if (start > 0) await deps.wait(SCAN_GAP_MS, signal);
    if (signal?.aborted) break;
    const batch = candidates.slice(start, start + batchSize);
    let lists: Map<string, Anime[]> | null = null;
    let skipFallback = false;
    if (deps.tasteLists && batch.length > 1) {
      try {
        lists = await deps.tasteLists(batch.map((user) => user.id), signal);
      } catch (cause) {
        if (signal?.aborted) break;
        // Offline or still rate-limited after client retry: don't cascade into per-user requests.
        if (cause instanceof AniListError && (cause.status === 0 || cause.status === 429)) skipFallback = true;
      }
    }
    for (const user of batch) {
      if (signal?.aborted) break;
      if (!skipFallback) {
        try {
          const theirTitles = lists ? (lists.get(user.id) ?? []) : await deps.tasteList(user.id, signal);
          const person = scorePersonWith(user, preparedMe, theirTitles);
          if (person) found.set(person.userId, person);
        } catch {
          // A private list, timeout, or a member who has left: nothing to compare.
          if (signal?.aborted) break;
        }
      }
      checked.push(user.id);
      if (!lists) report();
    }
    if (lists) report();
    // Persist incremental progress periodically so cancelling or losing the screen keeps checked candidates.
    if (checked.length - lastCheckpoint >= CHECKPOINT_INTERVAL && start + batch.length < candidates.length && !signal?.aborted) {
      lastCheckpoint = checked.length;
      deps.write(userId, buildScan(prior?.at ?? 0));
    }
  }
  // A scan stopped early keeps its finds but is not counted as fresh, so the next visit carries on.
  const scan = buildScan(signal?.aborted ? prior?.at ?? 0 : deps.now());
  deps.write(userId, scan);
  return scan;
}
