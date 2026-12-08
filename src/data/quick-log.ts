import { loadSession } from "./session";
import { type Anime, type MediaKind } from "./anime";
import { readDeviceCache, removeDeviceCache } from "./device-cache";
import { readLibraryFile, removeLibraryFiles, saveLibraryFile } from "./library-file";
import { markRecommendationsStale } from "./recommendation-cache";
import { notePersonaProgress } from "./persona-progress";
import { titleIsUnreleased, UNRELEASED_MESSAGE } from "./release";
import { invalidateFeeds } from "./feed-cache";
import { forgetScorePredictions } from "./score-prediction";
import {
  aniListStatus, appStatus, deleteEntry, entryScore, fetchFavouriteIds, fetchListCollection, fetchOwnEntry, saveEntry,
  setFavourite, type AniListStatus, type EntryChanges, type ListEntryRow,
} from "./anilist/library";
import { fuzzyToIso, isoToFuzzy, mediaToAnime } from "./anilist/media";
import { cachedMedia, rememberMedia } from "./anilist/media-cache";
import { gql } from "./anilist/client";
import { readLocal, updateLocal } from "./local-store";

/**
 * The member's library: their AniList anime and manga lists. Every save is a write to their AniList account; this
 * module keeps a copy in memory and on the phone so screens paint at once, and tells every screen when something
 * changed. Episode follows (airing alerts) and the dates of past rewatches have no place on AniList, so they are
 * kept on the phone (local-store.ts).
 */

export type QuickLogStatus = "plan" | "watching" | "completed" | "paused" | "dropped" | null;
export type QuickLogEntry = {
  score: number | null;
  status: QuickLogStatus;
  favorite: boolean;
  /** Episodes watched, or chapters read for manga. */
  episodes: number;
  following: boolean;
};

export function isQuickLogPickerEligible(anime: Anime) {
  return anime.score == null || anime.status !== "completed";
}

export function quickLogPickerPriority(anime: Anime) {
  if (anime.status === "watching") return 0;
  if (anime.score == null) return 1;
  return 2;
}

/** Library display status. A row without a status stays empty: it is neither planned nor completed. */
export function libraryStatus(status: string | null | undefined): Anime["status"] {
  if (status === "paused") return "on_hold";
  if (status === "plan") return "planned";
  if (status === "watching" || status === "completed" || status === "dropped") return status;
  return null;
}

export const emptyQuickLogEntry: QuickLogEntry = { score: null, status: null, favorite: false, episodes: 0, following: false };
/** No status, rating, progress or favorite: the title leaves the AniList list. */
export function isEmptyQuickLogEntry(entry: QuickLogEntry) {
  return entry.score == null && entry.status == null && !entry.favorite && entry.episodes === 0;
}
function hasLibraryContent(anime: Anime): boolean {
  return anime.score != null || anime.status != null || Boolean(anime.favorite) || anime.watched > 0;
}
/** The changes that take a title out of the library. */
export const REMOVE_FROM_LIBRARY = { score: null, status: null, favorite: false, episodes: 0 } satisfies Partial<QuickLogEntry>;
/** Undoing Watched also clears the progress filled by completion; ratings and favorites stay. */
export const CLEAR_WATCH_STATUS = { status: null, episodes: 0 } satisfies Partial<QuickLogEntry>;

export function quickWatchStep(status: QuickLogStatus | undefined, kind: MediaKind = "anime") {
  const reading = kind === "manga";
  if (status === "completed") return { label: "Completed", next: "rewatch", action: reading ? "Start a reread" : "Start a rewatch", notice: reading ? "Reread started" : "Rewatch started" } as const;
  if (status === "watching") return { label: reading ? "Reading" : "Watching", next: "completed", action: "Mark completed", notice: "Marked completed" } as const;
  return { label: status === "paused" ? "Paused" : status === "dropped" ? "Dropped" : "Not started", next: "watching", action: reading ? "Start reading" : "Start watching", notice: reading ? "Marked reading" : "Marked watching" } as const;
}

export async function cycleQuickWatchStatus(userId: string, anime: Anime, previous: QuickLogEntry): Promise<QuickLogEntry> {
  const { next } = quickWatchStep(previous.status, anime.kind);
  if (next === "rewatch") {
    await beginQuickLogRewatch(userId, anime.id);
    return loadQuickLogEntry(userId, anime.id).catch(() => ({ ...previous, status: "watching", episodes: 0 }));
  }
  return saveQuickLogEntry(userId, anime.id, previous, { ...previous, status: next }, Boolean(anime.airing), anime.episodes);
}

// --- what is held ---------------------------------------------------------------------------------------------------

/** AniList's own side of an entry, needed to save it again correctly. */
type EntryMeta = { listEntryId: number | null; aniStatus: AniListStatus | null; repeat: number; startedAt: string | null; completedAt: string | null; updatedAt: number | null };

const entryCache = new Map<string, QuickLogEntry>();
const metaCache = new Map<string, EntryMeta>();
const libraryCache = new Map<string, Anime[]>();
const libraryLoads = new Map<string, Promise<Anime[]>>();
const libraryRevisions = new Map<string, number>();
let activeQuickLogUserId: string | null = null;
let libraryGeneration = 0;
const libraryCacheKey = (userId: string) => `library:${userId}`;
function entryCacheKey(userId: string, mediaId: number) { return `${userId}:${mediaId}`; }
const memoryOnlyLibraries = new Set<string>();

function persistLibrary(userId: string, library: Anime[]) {
  if (!memoryOnlyLibraries.has(userId)) saveLibraryFile(userId, library, () => removeDeviceCache(libraryCacheKey(userId)));
}

function rememberEntry(userId: string, mediaId: number, entry: QuickLogEntry, justWatched = false) {
  entryCache.set(entryCacheKey(userId, mediaId), entry);
  const library = libraryCache.get(userId);
  if (!library) return;
  const existing = library.find((anime) => anime.id === mediaId);
  if (isEmptyQuickLogEntry(entry)) {
    if (!existing) return;
    const next = library.filter((anime) => anime.id !== mediaId);
    libraryCache.set(userId, next);
    persistLibrary(userId, next);
    return;
  }
  const status = libraryStatus(entry.status);
  const meta = metaCache.get(entryCacheKey(userId, mediaId));
  const base = existing ?? cachedMedia(mediaId);
  if (!base) { libraryLoadedAt.delete(userId); return; }
  const updated: Anime = {
    ...base, score: entry.score, status, watched: entry.status === "completed" && base.episodes > 0 ? base.episodes : entry.episodes,
    favorite: entry.favorite, following: entry.following, listEntryId: meta?.listEntryId ?? base.listEntryId ?? null, rewatches: meta?.repeat ?? base.rewatches,
  };
  const next = existing ? library.map((anime) => anime.id === mediaId ? updated : anime) : [updated, ...library];
  if (justWatched && existing) {
    const index = next.findIndex((anime) => anime.id === mediaId);
    next.unshift(...next.splice(index, 1));
  }
  libraryCache.set(userId, next);
  persistLibrary(userId, next);
}

export function getCachedQuickLogEntry(userId: string, mediaId: number): QuickLogEntry | null {
  return entryCache.get(entryCacheKey(userId, mediaId)) ?? null;
}
export function getCachedQuickLogEntryForActiveUser(mediaId: number): QuickLogEntry | null {
  return activeQuickLogUserId ? getCachedQuickLogEntry(activeQuickLogUserId, mediaId) : null;
}
export function getActiveQuickLogUserId() { return activeQuickLogUserId; }
/** The entry's AniList dates and rewatch count, from the list as it was last loaded (recaps). */
export function quickLogEntryDates(userId: string, mediaId: number): { startedAt: string | null; completedAt: string | null; repeat: number; rewatching: boolean; updatedAt: number | null } | null {
  const meta = metaCache.get(entryCacheKey(userId, mediaId));
  return meta ? { startedAt: meta.startedAt, completedAt: meta.completedAt, repeat: meta.repeat, rewatching: meta.aniStatus === "REPEATING", updatedAt: meta.updatedAt } : null;
}
/** Whether AniList has the entry as a rewatch (REPEATING), from the list as it was last loaded. */
export function isQuickLogRewatching(userId: string, mediaId: number): boolean {
  return metaCache.get(entryCacheKey(userId, mediaId))?.aniStatus === "REPEATING";
}
export function getCachedQuickLogLibrary(userId: string): Anime[] | null { return libraryCache.get(userId) ?? null; }

/** The last library this device saw for the member (memory first, then storage), for painting before AniList answers. */
export async function readCachedQuickLogLibrary(userId: string): Promise<Anime[] | null> {
  const memory = libraryCache.get(userId);
  if (memory) return memory;
  const generation = libraryGeneration;
  const file = await readLibraryFile(userId);
  if (generation !== libraryGeneration) return null;
  const stored = (file ?? await readDeviceCache<Anime[]>(libraryCacheKey(userId))) as Anime[] | null;
  if (generation !== libraryGeneration || !Array.isArray(stored)) return null;
  if (!libraryCache.has(userId)) {
    const visible = stored.filter(hasLibraryContent);
    libraryCache.set(userId, visible);
    for (const anime of visible) {
      if (!entryCache.has(entryCacheKey(userId, anime.id))) entryCache.set(entryCacheKey(userId, anime.id), entryFromAnime(anime));
    }
  }
  return libraryCache.get(userId) ?? stored;
}

/** Forget every member's library in memory and their saved files (sign-out). */
export function forgetQuickLogLibraries() {
  libraryGeneration++;
  activeQuickLogUserId = null;
  removeLibraryFiles();
  libraryCache.clear();
  libraryLoads.clear();
  libraryLoadedAt.clear();
  entryCache.clear();
  metaCache.clear();
  libraryRevisions.clear();
  memoryOnlyLibraries.clear();
}

const libraryLoadedAt = new Map<string, number>();
export const LIBRARY_FRESH_MS = 60_000;

export function libraryIsFresh(userId: string, maxAgeMs = LIBRARY_FRESH_MS, now = Date.now()): boolean {
  const at = libraryLoadedAt.get(userId);
  return at !== undefined && libraryCache.has(userId) && now - at < maxAgeMs;
}

type QuickLogChangeListener = (userId: string, mediaId: number) => void;
const changeListeners = new Set<QuickLogChangeListener>();
export function subscribeQuickLogChanges(listener: QuickLogChangeListener): () => void {
  changeListeners.add(listener);
  return () => { changeListeners.delete(listener); };
}
const showFollowListeners = new Set<(mediaId: number) => void>();
/** Hears when the member starts following a show's episodes (for asking notification permission). */
export function subscribeShowFollows(listener: (mediaId: number) => void): () => void {
  showFollowListeners.add(listener);
  return () => { showFollowListeners.delete(listener); };
}

function announceChange(userId: string, mediaId: number) {
  libraryRevisions.set(userId, (libraryRevisions.get(userId) ?? 0) + 1);
  if (!libraryCache.get(userId)?.some((anime) => anime.id === mediaId)) libraryLoadedAt.delete(userId);
  invalidateFeeds();
  for (const listener of [...changeListeners]) listener(userId, mediaId);
}

export async function quickLogSession() {
  const session = await loadSession();
  activeQuickLogUserId = session?.user.id ?? null;
  return activeQuickLogUserId;
}

export const QUICK_LOG_TIMEOUT_MESSAGE = "Saving took too long. Check your connection and try again.";
export const LIBRARY_CHANGED_MESSAGE = "Your list changed on AniList since this screen loaded. We loaded the latest; check it and save again.";

// --- episode follows (on the phone) ------------------------------------------------------------------------------------

const FOLLOWS = "airing-follows";
export async function followedShows(userId: string): Promise<number[]> {
  return readLocal<number[]>(FOLLOWS, userId, []);
}
async function setFollowing(userId: string, mediaId: number, following: boolean) {
  await updateLocal<number[]>(FOLLOWS, userId, [], (ids) => following ? [...new Set([...ids, mediaId])] : ids.filter((id) => id !== mediaId));
}

// --- one entry ----------------------------------------------------------------------------------------------------------

function metaFrom(row: ListEntryRow | null): EntryMeta {
  return {
    listEntryId: row?.id ?? null,
    aniStatus: row?.status ?? null,
    repeat: row?.repeat ?? 0,
    startedAt: row ? fuzzyToIso(row.startedAt) : null,
    completedAt: row ? fuzzyToIso(row.completedAt) : null,
    updatedAt: row?.updatedAt ?? null,
  };
}

function entryFromAnime(anime: Anime): QuickLogEntry {
  const status: QuickLogStatus = anime.status === "planned" ? "plan" : anime.status === "on_hold" ? "paused" : anime.status;
  return { score: anime.score, status, favorite: Boolean(anime.favorite), episodes: anime.watched, following: Boolean(anime.following) };
}

const OTHER_ENTRY = `query ($userId: Int, $mediaId: Int) { MediaList(userId: $userId, mediaId: $mediaId) {
  id status score(format: POINT_10_DECIMAL) progress repeat startedAt { year month day } completedAt { year month day } updatedAt
} }`;

export async function loadQuickLogEntry(userId: string, mediaId: number): Promise<QuickLogEntry> {
  const follows = await followedShows(userId);
  let row: ListEntryRow | null;
  let favourite: boolean;
  if (userId === activeQuickLogUserId || userId === (await loadSession())?.user.id) {
    ({ entry: row, favourite } = await fetchOwnEntry(mediaId));
  } else {
    const data = await gql<{ MediaList: ListEntryRow | null }>(OTHER_ENTRY, { userId: Number(userId), mediaId }).catch(() => ({ MediaList: null }));
    row = data.MediaList;
    favourite = false;
  }
  const entry: QuickLogEntry = {
    score: entryScore(row?.score),
    status: appStatus(row?.status),
    favorite: favourite,
    episodes: row?.progress ?? 0,
    following: follows.includes(mediaId),
  };
  metaCache.set(entryCacheKey(userId, mediaId), metaFrom(row));
  rememberEntry(userId, mediaId, entry);
  return entry;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Saves the change from `previous` to `next` on AniList. Returns the entry as stored, which can differ from `next`:
 * completing a title fills in its full episode count, and a rating with no status is saved as Completed (AniList
 * has no list entry without a status). Screens must keep the returned entry.
 */
export async function saveQuickLogEntry(userId: string, mediaId: number, previous: QuickLogEntry, next: QuickLogEntry, airing: boolean, totalEpisodes = 0, _options: { ratingSource?: "predicted" } = {}): Promise<QuickLogEntry> {
  let saved: QuickLogEntry = next.status === "completed" && totalEpisodes > 0 ? { ...next, episodes: totalEpisodes } : next;
  if (!Number.isInteger(saved.episodes) || saved.episodes < 0) throw new Error("Enter a whole number of 0 or more.");
  const startsProgress = (saved.score != null && saved.score !== previous.score)
    || (saved.status != null && saved.status !== "plan" && saved.status !== previous.status)
    || saved.episodes > previous.episodes;
  if (startsProgress && await titleIsUnreleased(mediaId)) throw new Error(UNRELEASED_MESSAGE);

  const key = entryCacheKey(userId, mediaId);
  const meta = metaCache.get(key) ?? metaFrom(null);
  const listChanged = previous.score !== saved.score || previous.status !== saved.status || previous.episodes !== saved.episodes;
  const kind = cachedMedia(mediaId)?.kind ?? libraryCache.get(userId)?.find((anime) => anime.id === mediaId)?.kind ?? "anime";

  if (listChanged) {
    const leavesList = saved.score == null && saved.status == null && saved.episodes === 0;
    if (leavesList) {
      if (meta.listEntryId) await deleteEntry(meta.listEntryId);
      metaCache.set(key, metaFrom(null));
    } else {
      // A rating or progress with no status: AniList needs one.
      if (saved.status == null) saved = { ...saved, status: saved.episodes > 0 && !(totalEpisodes > 0 && saved.episodes >= totalEpisodes) ? "watching" : "completed" };
      const status = aniListStatus(saved.status, meta.aniStatus);
      const changes: EntryChanges = { status, score: saved.score, progress: saved.episodes };
      if (status === "CURRENT" && !meta.startedAt) changes.startedAt = isoToFuzzy(today());
      if (status === "COMPLETED" && meta.aniStatus !== "COMPLETED") {
        if (!meta.completedAt || meta.aniStatus === "REPEATING") changes.completedAt = isoToFuzzy(today());
        if (!meta.startedAt) changes.startedAt = isoToFuzzy(today());
        // Finishing a rewatch counts it.
        if (meta.aniStatus === "REPEATING") changes.repeat = meta.repeat + 1;
      }
      const row = await saveEntry(mediaId, changes);
      metaCache.set(key, metaFrom(row));
      saved = { ...saved, score: entryScore(row.score), status: appStatus(row.status), episodes: row.progress ?? saved.episodes };
    }
  }
  if (previous.favorite !== saved.favorite) {
    const favourite = await setFavourite(kind, mediaId, saved.favorite).catch((cause: unknown) => {
      throw new Error(`${listChanged ? "Your list was saved, but " : ""}the favourite could not be changed: ${cause instanceof Error ? cause.message : String(cause)}`);
    });
    saved = { ...saved, favorite: favourite };
  }
  // Following a show's episodes is for airing alerts on this phone.
  const shouldFollow = airing && kind === "anime" && (saved.status === "plan" || saved.status === "watching");
  if (previous.following !== shouldFollow) {
    await setFollowing(userId, mediaId, shouldFollow);
    if (shouldFollow) for (const listener of [...showFollowListeners]) listener(mediaId);
  }
  const stored = { ...saved, following: shouldFollow };
  rememberEntry(userId, mediaId, stored, stored.episodes > previous.episodes);
  announceChange(userId, mediaId);
  if (previous.score !== stored.score) forgetScorePredictions(userId);
  if (previous.score !== stored.score || previous.status !== stored.status) await markRecommendationsStale(userId);
  if (previous.score !== stored.score) void notePersonaProgress(userId, previous.score == null && stored.score != null);
  return stored;
}

/** Log the next episode (or chapter) with the same capped progress and completion rules in every tracker. */
export async function logNextQuickLogEpisode(anime: Anime) {
  const userId = await quickLogSession();
  if (!userId) throw new Error("Your session expired. Sign in with AniList again to update progress.");
  const previous = await loadQuickLogEntry(userId, anime.id);
  const episodes = anime.episodes > 0 ? Math.min(previous.episodes + 1, anime.episodes) : previous.episodes + 1;
  const status: QuickLogStatus = anime.episodes > 0 && episodes >= anime.episodes ? "completed" : "watching";
  const next = { ...previous, status, episodes };
  if (next.episodes === previous.episodes && next.status === previous.status) return null;
  const entry = await saveQuickLogEntry(userId, anime.id, previous, next, Boolean(anime.airing), anime.episodes);
  return { previous, entry };
}

// --- watch dates and rewatches ---------------------------------------------------------------------------------------------

export type QuickLogWatch = { startDate: string; endDate: string; sequence: number; updatedAt: string | null; startedAt: string | null; completedAt: string | null };
export type QuickLogWatchSession = QuickLogWatch & { id: string; createdAt?: string | null };

export function quickLogWatchLabel(sequence: number) {
  return sequence === 1 ? "Original watch" : `Rewatch ${sequence - 1}`;
}

/** Earlier watches' dates, kept on the phone when a rewatch starts (AniList only stores the current watch's). */
type PastWatch = { sequence: number; startDate: string; endDate: string };
const PAST_WATCHES = "past-watches";
async function pastWatches(userId: string, mediaId: number): Promise<PastWatch[]> {
  const all = await readLocal<Record<string, PastWatch[]>>(PAST_WATCHES, userId, {});
  return all[String(mediaId)] ?? [];
}
async function setPastWatches(userId: string, mediaId: number, watches: PastWatch[]) {
  await updateLocal<Record<string, PastWatch[]>>(PAST_WATCHES, userId, {}, (all) => ({ ...all, [String(mediaId)]: watches }));
}

async function ensureMeta(userId: string, mediaId: number): Promise<EntryMeta> {
  const known = metaCache.get(entryCacheKey(userId, mediaId));
  if (known) return known;
  await loadQuickLogEntry(userId, mediaId);
  return metaCache.get(entryCacheKey(userId, mediaId)) ?? metaFrom(null);
}

function watchFromMeta(meta: EntryMeta): QuickLogWatch {
  return {
    startDate: meta.startedAt ?? "", endDate: meta.completedAt ?? "", sequence: meta.repeat + (meta.aniStatus === "REPEATING" ? 2 : 1),
    updatedAt: meta.updatedAt ? new Date(meta.updatedAt * 1000).toISOString() : null, startedAt: meta.startedAt, completedAt: meta.completedAt,
  };
}

export async function loadQuickLogWatch(userId: string, mediaId: number): Promise<QuickLogWatch> {
  await loadQuickLogEntry(userId, mediaId);
  return watchFromMeta(await ensureMeta(userId, mediaId));
}

export async function loadQuickLogWatchSessions(userId: string, mediaId: number): Promise<QuickLogWatchSession[]> {
  const current = await loadQuickLogWatch(userId, mediaId);
  const past = (await pastWatches(userId, mediaId)).filter((watch) => watch.sequence < current.sequence);
  return [
    ...past.map((watch) => ({ id: `past-${watch.sequence}`, sequence: watch.sequence, startDate: watch.startDate, endDate: watch.endDate, startedAt: watch.startDate || null, completedAt: watch.endDate || null, updatedAt: null })),
    { ...current, id: "current" },
  ];
}

export async function saveQuickLogPastWatchDates(userId: string, mediaId: number, previous: QuickLogWatchSession, startDate: string, endDate: string): Promise<QuickLogWatchSession> {
  const validation = quickLogDateError(startDate, endDate);
  if (validation) throw new Error(validation);
  if (startDate === previous.startDate && endDate === previous.endDate) return previous;
  const past = await pastWatches(userId, mediaId);
  const others = past.filter((watch) => watch.sequence !== previous.sequence);
  await setPastWatches(userId, mediaId, [...others, { sequence: previous.sequence, startDate, endDate }].sort((a, b) => a.sequence - b.sequence));
  announceChange(userId, mediaId);
  return { ...previous, startDate, endDate, startedAt: startDate || null, completedAt: endDate || null };
}

/** Dates are calendar days. */
export function quickLogDateError(startDate: string, endDate: string): string | null {
  for (const [label, value] of [["Start", startDate], ["End", endDate]]) {
    if (value && (value.startsWith("0000-") || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + "T00:00:00Z")) || new Date(value + "T00:00:00Z").toISOString().slice(0, 10) !== value)) return `${label} date must be a valid date in YYYY-MM-DD format.`;
  }
  return startDate && endDate && endDate < startDate ? "End date must be on or after the start date." : null;
}

export async function saveQuickLogWatchDates(userId: string, mediaId: number, previous: QuickLogWatch, startDate: string, endDate: string, _entry: QuickLogEntry, _librarySaved: boolean) {
  const validation = quickLogDateError(startDate, endDate);
  if (validation) throw new Error(validation);
  const changes: EntryChanges = {};
  if (startDate !== previous.startDate) changes.startedAt = isoToFuzzy(startDate);
  if (endDate !== previous.endDate) changes.completedAt = isoToFuzzy(endDate);
  if (!Object.keys(changes).length) return;
  const row = await saveEntry(mediaId, changes);
  metaCache.set(entryCacheKey(userId, mediaId), metaFrom(row));
  announceChange(userId, mediaId);
}

async function beginQuickLogRewatch(userId: string, mediaId: number): Promise<void> {
  if (await quickLogSession() !== userId) throw new Error("Your session changed. Sign in again.");
  const meta = await ensureMeta(userId, mediaId);
  const finished = watchFromMeta(meta);
  const past = await pastWatches(userId, mediaId);
  await setPastWatches(userId, mediaId, [...past.filter((watch) => watch.sequence !== finished.sequence), { sequence: finished.sequence, startDate: finished.startDate, endDate: finished.endDate }]);
  const row = await saveEntry(mediaId, { status: "REPEATING", progress: 0, startedAt: isoToFuzzy(today()), completedAt: null });
  metaCache.set(entryCacheKey(userId, mediaId), metaFrom(row));
  const cached = getCachedQuickLogEntry(userId, mediaId);
  if (cached) rememberEntry(userId, mediaId, { ...cached, status: "watching", episodes: 0 });
  announceChange(userId, mediaId);
  await markRecommendationsStale(userId);
}

export async function startQuickLogRewatch(userId: string, mediaId: number): Promise<{ entry: QuickLogEntry; watch: QuickLogWatch }> {
  await beginQuickLogRewatch(userId, mediaId);
  const [entry, watch] = await Promise.all([loadQuickLogEntry(userId, mediaId), loadQuickLogWatch(userId, mediaId)]);
  return { entry, watch };
}

/** Undo the current rewatch: the previous watch (its dates kept on the phone) becomes current again. */
export async function cancelQuickLogRewatch(userId: string, mediaId: number, previous: QuickLogWatchSession) {
  if (previous.sequence < 2) throw new Error("The original watch cannot be cancelled.");
  if (await quickLogSession() !== userId) throw new Error("Your session changed. Sign in again.");
  const meta = await ensureMeta(userId, mediaId);
  if (meta.aniStatus !== "REPEATING") throw new Error(LIBRARY_CHANGED_MESSAGE);
  const past = await pastWatches(userId, mediaId);
  const restored = past.find((watch) => watch.sequence === previous.sequence - 1);
  const total = cachedMedia(mediaId)?.episodes ?? 0;
  const row = await saveEntry(mediaId, {
    status: "COMPLETED", progress: total || undefined,
    startedAt: isoToFuzzy(restored?.startDate), completedAt: isoToFuzzy(restored?.endDate),
  });
  await setPastWatches(userId, mediaId, past.filter((watch) => watch.sequence < previous.sequence - 1));
  metaCache.set(entryCacheKey(userId, mediaId), metaFrom(row));
  libraryLoadedAt.delete(userId);
  announceChange(userId, mediaId);
  await markRecommendationsStale(userId);
  const [entry, watch, remaining] = await Promise.all([loadQuickLogEntry(userId, mediaId), loadQuickLogWatch(userId, mediaId), loadQuickLogWatchSessions(userId, mediaId)]);
  return { entry, watch, sessions: remaining };
}

// --- the whole library ---------------------------------------------------------------------------------------------------

/**
 * The member's whole library (anime then manga, most recently updated first), fresh from AniList. Callers that ask
 * while a load is already running share it.
 */
export function loadQuickLogLibrary(userId: string, options: { persist?: boolean } = {}): Promise<Anime[]> {
  if (options.persist === false && getActiveQuickLogUserId() !== userId) memoryOnlyLibraries.add(userId);
  const running = libraryLoads.get(userId);
  if (running) return running;
  const generation = libraryGeneration;
  const load = fetchLibrary(userId, generation)
    .finally(() => { if (libraryLoads.get(userId) === load) libraryLoads.delete(userId); });
  libraryLoads.set(userId, load);
  return load;
}

async function fetchLibrary(userId: string, generation: number): Promise<Anime[]> {
  const memberId = Number(userId);
  if (!Number.isInteger(memberId)) return [];
  const [anime, manga, favouriteAnime, favouriteManga, follows] = await Promise.all([
    fetchListCollection(memberId, "anime"),
    fetchListCollection(memberId, "manga"),
    fetchFavouriteIds(memberId, "anime").catch(() => [] as number[]),
    fetchFavouriteIds(memberId, "manga").catch(() => [] as number[]),
    followedShows(userId),
  ]);
  if (generation !== libraryGeneration) return [];
  const favourites = new Set([...favouriteAnime, ...favouriteManga]);
  rememberMedia([...anime, ...manga].map((entry) => entry.media));
  const rows = [...anime, ...manga].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const library: Anime[] = rows.map((row) => {
    const title = mediaToAnime(row.media);
    const status = appStatus(row.status);
    const entry: QuickLogEntry = { score: entryScore(row.score), status, favorite: favourites.has(row.mediaId), episodes: row.progress ?? 0, following: follows.includes(row.mediaId) };
    entryCache.set(entryCacheKey(userId, row.mediaId), entry);
    metaCache.set(entryCacheKey(userId, row.mediaId), metaFrom(row));
    return {
      ...title,
      score: entry.score,
      status: libraryStatus(status),
      watched: status === "completed" && title.episodes > 0 ? title.episodes : entry.episodes,
      volumesRead: row.progressVolumes ?? undefined,
      favorite: entry.favorite,
      following: entry.following,
      listEntryId: row.id,
      rewatches: row.repeat ?? 0,
    };
  });
  // Favourites that are not on a list still belong in the library.
  const listed = new Set(library.map((anime) => anime.id));
  const unlisted = [...favourites].filter((id) => !listed.has(id));
  if (unlisted.length) {
    const { getMedia } = await import("./anilist/media-cache");
    const titles = await getMedia(unlisted).catch(() => new Map<number, Anime>());
    for (const id of unlisted) {
      const title = titles.get(id);
      if (!title) continue;
      entryCache.set(entryCacheKey(userId, id), { ...emptyQuickLogEntry, favorite: true });
      library.push({ ...title, favorite: true, status: null, score: null, watched: 0 });
    }
  }
  if (generation !== libraryGeneration) return [];
  libraryCache.set(userId, library);
  libraryLoadedAt.set(userId, Date.now());
  persistLibrary(userId, library);
  return library;
}
