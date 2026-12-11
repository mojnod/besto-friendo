import { loadSession } from "./session";
import { type Anime, type MediaKind } from "./anime";
import { readDeviceCache, removeDeviceCache } from "./device-cache";
import { readLibrarySnapshot, removeLibraryFiles, saveLibraryFile } from "./library-file";
import { markRecommendationsStale } from "./recommendation-cache";
import { notePersonaProgress } from "./persona-progress";
import { titleIsUnreleased, UNRELEASED_MESSAGE } from "./release";
import { invalidateFeeds } from "./feed-cache";
import {
  aniListStatus, appStatus, deleteEntry, entryScore, fetchFavouriteIds, fetchLibraryBundle, fetchListCollection, fetchOwnEntry, saveEntry,
  setFavourite, type AniListStatus, type EntryChanges, type ListEntryRow,
} from "./anilist/library";
import { fuzzyToIso, isoToFuzzy, mediaToAnime } from "./anilist/media";
import { cachedMedia, rememberMedia } from "./anilist/media-cache";
import { gql, onAniListForget, type GqlOptions } from "./anilist/client";
import { readLocal, updateLocal } from "./local-store";
import { createKeyedCache } from "./keyed-cache";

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
type EntryMeta = { listEntryId: number | null; aniStatus: AniListStatus | null; repeat: number; startedAt: string | null; completedAt: string | null; updatedAt: number | null; note: string; customLists?: string[] };
type SavedEntry = { entry: QuickLogEntry; meta: EntryMeta };
const ENTRY_FRESH_MS = 5 * 60_000;
const savedEntries = createKeyedCache<SavedEntry>({ name: "recent-library-entry", version: 1, ttlMs: ENTRY_FRESH_MS, maxEntries: 80, persist: true, sealed: true });

const entryCache = new Map<string, QuickLogEntry>();
const metaCache = new Map<string, EntryMeta>();
const entryCheckedAt = new Map<string, number>();
const libraryCache = new Map<string, Anime[]>();
const libraryRestores = new Map<string, Promise<Anime[] | null>>();
const libraryLoads = new Map<string, Promise<Anime[]>>();
const libraryRevisions = new Map<string, number>();
let activeQuickLogUserId: string | null = null;
let libraryGeneration = 0;
const libraryCacheKey = (userId: string) => `library:${userId}`;
function entryCacheKey(userId: string, mediaId: number) { return `${userId}:${mediaId}`; }
const memoryOnlyLibraries = new Set<string>();

function collectEntryMetas(userId: string): Record<string, EntryMeta> | undefined {
  const prefix = `${userId}:`;
  const metas: Record<string, EntryMeta> = {};
  let count = 0;
  for (const [key, meta] of metaCache) {
    if (!key.startsWith(prefix)) continue;
    metas[key.slice(prefix.length)] = meta;
    count++;
  }
  return count > 0 ? metas : undefined;
}

function persistLibrary(userId: string, library: Anime[]) {
  if (!memoryOnlyLibraries.has(userId)) saveLibraryFile(userId, library, () => removeDeviceCache(libraryCacheKey(userId)), libraryLoadedAt.get(userId), collectEntryMetas(userId));
}

function rememberEntry(userId: string, mediaId: number, entry: QuickLogEntry, justWatched = false, volumesRead?: number) {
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
    ...(base.kind === "manga" ? { volumesRead: entry.status === "completed" && (base.volumes ?? 0) > 0 ? base.volumes : volumesRead ?? base.volumesRead } : {}),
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
export function getFreshQuickLogEntry(userId: string, mediaId: number): QuickLogEntry | null {
  const key = entryCacheKey(userId, mediaId);
  const at = entryCheckedAt.get(key);
  return at !== undefined && Date.now() - at < ENTRY_FRESH_MS ? entryCache.get(key) ?? null : null;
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
/** Cached custom-list memberships for one entry from hydrated metaCache, or null when not yet known. */
export function getCachedCustomLists(userId: string, mediaId: number): { enabled: string[]; onList: boolean } | null {
  const meta = metaCache.get(entryCacheKey(userId, mediaId));
  if (!meta || meta.customLists === undefined) return null;
  return { enabled: [...meta.customLists], onList: meta.listEntryId != null || meta.aniStatus != null };
}
/** Updates cached entry metadata (and persists if the library is cached) after saving custom lists. */
export function noteCustomListsSaved(userId: string, mediaId: number, enabled: string[], listEntryId?: number | null) {
  const key = entryCacheKey(userId, mediaId);
  const prev = metaCache.get(key);
  const nextMeta: EntryMeta = {
    ...(prev ?? metaFrom(null)),
    ...(listEntryId != null && (!prev || prev.listEntryId == null) ? { listEntryId } : {}),
    ...(!prev?.aniStatus ? { aniStatus: "PLANNING" as AniListStatus } : {}),
    customLists: [...enabled],
  };
  metaCache.set(key, nextMeta);
  const entry = entryCache.get(key);
  if (entry) saveEntrySnapshot(userId, mediaId, entry);
  const library = libraryCache.get(userId);
  if (library) persistLibrary(userId, library);
}
export function getCachedQuickLogLibrary(userId: string): Anime[] | null { return libraryCache.get(userId) ?? null; }

/** The last library this device saw for the member (memory first, then storage), for painting before AniList answers. */
export function readCachedQuickLogLibrary(userId: string): Promise<Anime[] | null> {
  const memory = libraryCache.get(userId);
  if (memory) return Promise.resolve(memory);
  const pending = libraryRestores.get(userId);
  if (pending) return pending;
  const restore = restoreQuickLogLibrary(userId).finally(() => { if (libraryRestores.get(userId) === restore) libraryRestores.delete(userId); });
  libraryRestores.set(userId, restore);
  return restore;
}

function isValidEntryMeta(value: unknown): value is EntryMeta {
  if (!value || typeof value !== "object") return false;
  const meta = value as Partial<EntryMeta>;
  return (meta.listEntryId === null || typeof meta.listEntryId === "number")
    && (meta.aniStatus === null || typeof meta.aniStatus === "string")
    && typeof meta.repeat === "number"
    && (meta.startedAt === null || typeof meta.startedAt === "string")
    && (meta.completedAt === null || typeof meta.completedAt === "string")
    && (meta.updatedAt === null || typeof meta.updatedAt === "number")
    && typeof meta.note === "string"
    && (meta.customLists === undefined || (Array.isArray(meta.customLists) && meta.customLists.every((item) => typeof item === "string")));
}

async function restoreQuickLogLibrary(userId: string): Promise<Anime[] | null> {
  const generation = libraryGeneration;
  const file = await readLibrarySnapshot(userId);
  if (generation !== libraryGeneration) return null;
  const stored = (file?.rows ?? await readDeviceCache<Anime[]>(libraryCacheKey(userId))) as Anime[] | null;
  if (generation !== libraryGeneration || !Array.isArray(stored)) return null;
  if (!libraryCache.has(userId)) {
    const visible = stored.filter(hasLibraryContent);
    libraryCache.set(userId, visible);
    if (file?.syncedAt) libraryLoadedAt.set(userId, file.syncedAt);
    rememberMedia(visible);
    const metas = file?.metas;
    for (const anime of visible) {
      const key = entryCacheKey(userId, anime.id);
      if (!entryCache.has(key)) entryCache.set(key, entryFromAnime(anime));
      const savedMeta = metas?.[String(anime.id)];
      if (isValidEntryMeta(savedMeta)) {
        if (!metaCache.has(key)) {
          metaCache.set(key, {
            ...savedMeta,
            ...(savedMeta.customLists ? { customLists: [...savedMeta.customLists] } : {}),
          });
        }
        if (file?.syncedAt && !entryCheckedAt.has(key)) entryCheckedAt.set(key, file.syncedAt);
      }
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
  libraryRestores.clear();
  libraryLoads.clear();
  libraryLoadedAt.clear();
  entryCache.clear();
  metaCache.clear();
  entryCheckedAt.clear();
  savedEntries.forget();
  libraryRevisions.clear();
  memoryOnlyLibraries.clear();
}

if (typeof onAniListForget === "function") onAniListForget(forgetQuickLogLibraries);

const libraryLoadedAt = new Map<string, number>();
export const LIBRARY_FRESH_MS = 20 * 60_000;

export function libraryIsFresh(userId: string, maxAgeMs = LIBRARY_FRESH_MS, now = Date.now()): boolean {
  const at = libraryLoadedAt.get(userId);
  return at !== undefined && at <= now && libraryCache.has(userId) && now - at < maxAgeMs;
}

type QuickLogChangeListener = (userId: string, mediaId: number) => void;
const changeListeners = new Set<QuickLogChangeListener>();
export function subscribeQuickLogChanges(listener: QuickLogChangeListener): () => void {
  changeListeners.add(listener);
  return () => { changeListeners.delete(listener); };
}
const showFollowListeners = new Set<(mediaId: number) => void>();
const followChangeListeners = new Set<() => void>();
/** Hears when the member starts following a show's episodes (for asking notification permission). */
export function subscribeShowFollows(listener: (mediaId: number) => void): () => void {
  showFollowListeners.add(listener);
  return () => { showFollowListeners.delete(listener); };
}
export function subscribeFollowChanges(listener: () => void): () => void {
  followChangeListeners.add(listener);
  return () => { followChangeListeners.delete(listener); };
}

function announceChange(userId: string, mediaId: number) {
  libraryRevisions.set(userId, (libraryRevisions.get(userId) ?? 0) + 1);
  invalidateFeeds(undefined, "own-list");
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
  for (const listener of followChangeListeners) listener();
}

// --- one entry ----------------------------------------------------------------------------------------------------------

function customListsFrom(raw: ListEntryRow["customLists"]): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  return Object.entries(raw).flatMap(([name, enabled]) => enabled ? [name] : []);
}

function metaFrom(row: ListEntryRow | null): EntryMeta {
  const customLists = row ? customListsFrom(row.customLists) : undefined;
  return {
    listEntryId: row?.id ?? null,
    aniStatus: row?.status ?? null,
    repeat: row?.repeat ?? 0,
    startedAt: row ? fuzzyToIso(row.startedAt) : null,
    completedAt: row ? fuzzyToIso(row.completedAt) : null,
    updatedAt: row?.updatedAt ?? null,
    note: row?.notes ?? "",
    ...(customLists !== undefined ? { customLists } : {}),
  };
}

function entryFromAnime(anime: Anime): QuickLogEntry {
  const status: QuickLogStatus = anime.status === "planned" ? "plan" : anime.status === "on_hold" ? "paused" : anime.status;
  return { score: anime.score, status, favorite: Boolean(anime.favorite), episodes: anime.watched, following: Boolean(anime.following) };
}

const OTHER_ENTRY = `query ($userId: Int, $mediaId: Int) { MediaList(userId: $userId, mediaId: $mediaId) {
  id status score(format: POINT_10_DECIMAL) progress repeat startedAt { year month day } completedAt { year month day } updatedAt
} }`;

type EntryReadOptions = Pick<GqlOptions, "signal" | "priority" | "cacheMs">;

async function readQuickLogEntry(userId: string, mediaId: number, options: EntryReadOptions) {
  const key = entryCacheKey(userId, mediaId);
  if (options.signal?.aborted) throw new Error("The entry load was cancelled.");
  const cached = options.cacheMs === 0 ? null : getFreshQuickLogEntry(userId, mediaId);
  const cachedMeta = metaCache.get(key);
  if (cached && cachedMeta) return { entry: cached, meta: cachedMeta };
  const before = entryCache.get(key);
  const generation = libraryGeneration;
  const follows = await followedShows(userId);
  const own = userId === activeQuickLogUserId || userId === (await loadSession())?.user.id;
  const saved = own && options.cacheMs !== 0 ? await savedEntries.read(key).catch(() => null) : null;
  if (generation !== libraryGeneration || options.signal?.aborted) throw new Error("The entry load was cancelled.");
  const snapshot = saved && savedEntries.isFresh(saved) && saved.at >= (libraryLoadedAt.get(userId) ?? 0) ? saved : null;
  const following = follows.includes(mediaId);
  const result = snapshot
    ? { entry: { ...snapshot.value.entry, following }, meta: snapshot.value.meta }
    : await fetchQuickLogEntry(userId, mediaId, own, following, options);
  // A read already on its way can arrive after a local save has supplied a newer entry.
  if (generation !== libraryGeneration || options.signal?.aborted) throw new Error("The entry load was cancelled.");
  const latest = entryCache.get(key);
  const latestMeta = metaCache.get(key);
  if (latest && latest !== before && latestMeta) return { entry: latest, meta: latestMeta };
  metaCache.set(key, result.meta);
  entryCheckedAt.set(key, snapshot?.at ?? Date.now());
  rememberEntry(userId, mediaId, result.entry);
  if (own && !snapshot) savedEntries.write(key, result);
  return result;
}

async function fetchQuickLogEntry(userId: string, mediaId: number, own: boolean, following: boolean, options: EntryReadOptions): Promise<SavedEntry> {
  const { entry: row, favourite } = own ? await fetchOwnEntry(mediaId, options) : {
    entry: (await gql<{ MediaList: ListEntryRow | null }>(OTHER_ENTRY, { userId: Number(userId), mediaId }, { ...options, cacheTags: ["library"] }).catch(() => ({ MediaList: null }))).MediaList,
    favourite: false,
  };
  return {
    entry: { score: entryScore(row?.score), status: appStatus(row?.status), favorite: favourite, episodes: row?.progress ?? 0, following },
    meta: own && !row ? { ...metaFrom(null), customLists: [] } : metaFrom(row),
  };
}

function saveEntrySnapshot(userId: string, mediaId: number, entry: QuickLogEntry) {
  const key = entryCacheKey(userId, mediaId);
  const meta = metaCache.get(key);
  if (!meta) return;
  entryCheckedAt.set(key, Date.now());
  savedEntries.write(key, { entry, meta });
}

export async function loadQuickLogEntry(userId: string, mediaId: number, options: EntryReadOptions = {}): Promise<QuickLogEntry> {
  return (await readQuickLogEntry(userId, mediaId, options)).entry;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Saves the change from `previous` to `next` on AniList. Returns the entry as stored, which can differ from `next`:
 * completing a title fills in its full episode count, and a rating with no status is saved as Completed (AniList
 * has no list entry without a status). Screens must keep the returned entry.
 */
export async function saveQuickLogEntry(userId: string, mediaId: number, previous: QuickLogEntry, next: QuickLogEntry, airing: boolean, totalEpisodes = 0, options: {
  ratingSource?: "predicted";
  fields?: Pick<EntryChanges, "startedAt" | "completedAt" | "notes">;
} = {}): Promise<QuickLogEntry> {
  const libraryMedia = libraryCache.get(userId)?.find((anime) => anime.id === mediaId);
  const knownMedia = cachedMedia(mediaId) ?? libraryMedia;
  const resolvedTotal = totalEpisodes > 0 ? totalEpisodes : (knownMedia?.episodes || libraryMedia?.episodes || 0);
  const resolvedVolumes = knownMedia?.volumes ?? libraryMedia?.volumes ?? 0;
  let saved: QuickLogEntry = next;
  if (saved.status === "completed" && resolvedTotal > 0 && saved.episodes < resolvedTotal) saved = { ...saved, episodes: resolvedTotal };
  if (!Number.isInteger(saved.episodes) || saved.episodes < 0) throw new Error("Enter a whole number of 0 or more.");
  const startsProgress = (saved.score != null && saved.score !== previous.score)
    || (saved.status != null && saved.status !== "plan" && saved.status !== previous.status)
    || saved.episodes > previous.episodes;
  if (startsProgress && await titleIsUnreleased(mediaId)) throw new Error(UNRELEASED_MESSAGE);

  const key = entryCacheKey(userId, mediaId);
  const generation = libraryGeneration;
  const listChanged = previous.score !== saved.score || previous.status !== saved.status || previous.episodes !== saved.episodes;
  const hasFields = Boolean(options.fields && Object.values(options.fields).some((value) => value !== undefined));
  let fetchedKind: MediaKind | undefined;
  if (!metaCache.has(key) && (listChanged || hasFields) && userId.trim() !== "" && Number.isInteger(Number(userId))) {
    const { entry: remote, kind: remoteKind } = await fetchOwnEntry(mediaId, { cacheMs: 0 });
    if (generation !== libraryGeneration) throw new Error("Your session changed. Sign in again.");
    fetchedKind = remoteKind;
    metaCache.set(key, metaFrom(remote));
  }
  const meta = metaCache.get(key) ?? metaFrom(null);
  const kind = knownMedia?.kind ?? libraryMedia?.kind ?? fetchedKind ?? "anime";
  const changes: EntryChanges = {};
  entryCheckedAt.delete(key);
  savedEntries.invalidate(key);

  if (listChanged) {
    const leavesList = saved.score == null && saved.status == null && saved.episodes === 0;
    if (leavesList) {
      if (options.fields?.notes || options.fields?.startedAt || options.fields?.completedAt) {
        Object.assign(changes, { status: "PLANNING", score: null, progress: 0 });
      } else {
        if (meta.listEntryId) await deleteEntry(meta.listEntryId);
        metaCache.set(key, { ...metaFrom(null), customLists: [] });
      }
    } else {
      // A rating or progress with no status: AniList needs one.
      if (saved.status == null) saved = { ...saved, status: saved.episodes > 0 && !(resolvedTotal > 0 && saved.episodes >= resolvedTotal) ? "watching" : "completed" };
      if (saved.status === "completed" && resolvedTotal > 0 && saved.episodes < resolvedTotal) saved = { ...saved, episodes: resolvedTotal };
      const status = aniListStatus(saved.status, meta.aniStatus);
      if (!meta.listEntryId || status !== meta.aniStatus) changes.status = status;
      if (saved.score !== previous.score) changes.score = saved.score;
      if (saved.episodes !== previous.episodes) changes.progress = saved.episodes;
      if (kind === "manga" && saved.status === "completed" && resolvedVolumes > 0) changes.progressVolumes = resolvedVolumes;
      if (status === "CURRENT" && !meta.startedAt) changes.startedAt = isoToFuzzy(today());
      if (status === "COMPLETED" && meta.aniStatus !== "COMPLETED") {
        if (!meta.completedAt || meta.aniStatus === "REPEATING") changes.completedAt = isoToFuzzy(today());
        if (!meta.startedAt) changes.startedAt = isoToFuzzy(today());
        // Finishing a rewatch counts it.
        if (meta.aniStatus === "REPEATING") changes.repeat = meta.repeat + 1;
      }
    }
  }
  const extra = options.fields;
  if (!metaCache.get(key)?.listEntryId && !changes.status && (extra?.notes || extra?.startedAt || extra?.completedAt)) {
    changes.status = "PLANNING";
  }
  if (metaCache.get(key)?.listEntryId || changes.status || extra?.notes || extra?.startedAt || extra?.completedAt) Object.assign(changes, extra);
  let savedVolumes: number | undefined;
  if (Object.keys(changes).length) {
    const row = await saveEntry(mediaId, changes);
    metaCache.set(key, metaFrom(row));
    saved = { ...saved, score: entryScore(row.score), status: appStatus(row.status), episodes: row.progress ?? saved.episodes };
    savedVolumes = row.progressVolumes ?? undefined;
  }
  if (previous.favorite !== saved.favorite) {
    const favourite = await setFavourite(kind, mediaId, saved.favorite).catch((cause: unknown) => {
      entryCheckedAt.delete(key);
      throw new Error(`${listChanged || Object.keys(changes).length ? "Your list was saved, but " : ""}the favourite could not be changed: ${cause instanceof Error ? cause.message : String(cause)}`);
    });
    saved = { ...saved, favorite: favourite };
  }
  if (generation !== libraryGeneration) throw new Error("Your session changed. Sign in again.");
  // Following a show's episodes is for airing alerts on this phone.
  const shouldFollow = airing && kind === "anime" && (saved.status === "plan" || saved.status === "watching");
  if (previous.following !== shouldFollow) {
    await setFollowing(userId, mediaId, shouldFollow);
    if (shouldFollow) for (const listener of [...showFollowListeners]) listener(mediaId);
  }
  const stored = { ...saved, following: shouldFollow };
  rememberEntry(userId, mediaId, stored, stored.episodes > previous.episodes, savedVolumes);
  saveEntrySnapshot(userId, mediaId, stored);
  announceChange(userId, mediaId);
  if (previous.score !== stored.score || previous.status !== stored.status) void markRecommendationsStale(userId);
  if (previous.score !== stored.score) void notePersonaProgress(userId, previous.score == null && stored.score != null);
  return stored;
}

/** Log the next episode (or chapter) with the same capped progress and completion rules in every tracker. */
export function nextQuickLogProgress(anime: Pick<Anime, "episodes" | "watched">) {
  return anime.episodes > 0 ? Math.min(anime.watched + 1, anime.episodes) : anime.watched + 1;
}

const progressWrites = new Map<string, Promise<unknown>>();
export async function logNextQuickLogEpisode(anime: Anime) {
  const userId = await quickLogSession();
  if (!userId) throw new Error("Your session expired. Sign in with AniList again to update progress.");
  const key = entryCacheKey(userId, anime.id);
  const generation = libraryGeneration;
  const write = (progressWrites.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    if (generation !== libraryGeneration) throw new Error("Your session changed. Sign in again.");
    const previous = getFreshQuickLogEntry(userId, anime.id) ?? await loadQuickLogEntry(userId, anime.id);
    const episodes = nextQuickLogProgress({ episodes: anime.episodes, watched: previous.episodes });
    const status: QuickLogStatus = anime.episodes > 0 && episodes >= anime.episodes ? "completed" : "watching";
    const next = { ...previous, status, episodes };
    if (next.episodes === previous.episodes && next.status === previous.status) return null;
    const entry = await saveQuickLogEntry(userId, anime.id, previous, next, Boolean(anime.airing), anime.episodes);
    return { previous, entry };
  });
  progressWrites.set(key, write);
  try { return await write; }
  finally { if (progressWrites.get(key) === write) progressWrites.delete(key); }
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
  return quickLogWatchSessions(userId, mediaId, await loadQuickLogWatch(userId, mediaId));
}

async function quickLogWatchSessions(userId: string, mediaId: number, current: QuickLogWatch): Promise<QuickLogWatchSession[]> {
  const past = (await pastWatches(userId, mediaId)).filter((watch) => watch.sequence < current.sequence);
  return [
    ...past.map((watch) => ({ id: `past-${watch.sequence}`, sequence: watch.sequence, startDate: watch.startDate, endDate: watch.endDate, startedAt: watch.startDate || null, completedAt: watch.endDate || null, updatedAt: null })),
    { ...current, id: "current" },
  ];
}

export async function loadQuickLogEditor(userId: string, mediaId: number, options: EntryReadOptions = {}) {
  const { entry, meta } = await readQuickLogEntry(userId, mediaId, options);
  const watch = watchFromMeta(meta);
  return { entry, note: meta.note, watch, sessions: await quickLogWatchSessions(userId, mediaId, watch) };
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

export function quickLogDateChanges(previous: QuickLogWatch, startDate: string, endDate: string): Pick<EntryChanges, "startedAt" | "completedAt"> {
  const changes: Pick<EntryChanges, "startedAt" | "completedAt"> = {};
  if (startDate !== previous.startDate) changes.startedAt = isoToFuzzy(startDate);
  if (endDate !== previous.endDate) changes.completedAt = isoToFuzzy(endDate);
  return changes;
}

export async function saveQuickLogWatchDates(userId: string, mediaId: number, previous: QuickLogWatch, startDate: string, endDate: string, _entry: QuickLogEntry, _librarySaved: boolean) {
  const validation = quickLogDateError(startDate, endDate);
  if (validation) throw new Error(validation);
  const changes = quickLogDateChanges(previous, startDate, endDate);
  if (!Object.keys(changes).length) return;
  const row = await saveEntry(mediaId, changes);
  updateEntryFromSavedRow(userId, mediaId, row);
  announceChange(userId, mediaId);
}

async function beginQuickLogRewatch(userId: string, mediaId: number): Promise<void> {
  if (await quickLogSession() !== userId) throw new Error("Your session changed. Sign in again.");
  const meta = await ensureMeta(userId, mediaId);
  const finished = watchFromMeta(meta);
  const past = await pastWatches(userId, mediaId);
  await setPastWatches(userId, mediaId, [...past.filter((watch) => watch.sequence !== finished.sequence), { sequence: finished.sequence, startDate: finished.startDate, endDate: finished.endDate }]);
  const row = await saveEntry(mediaId, { status: "REPEATING", progress: 0, startedAt: isoToFuzzy(today()), completedAt: null });
  updateEntryFromSavedRow(userId, mediaId, row);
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
  updateEntryFromSavedRow(userId, mediaId, row);
  announceChange(userId, mediaId);
  await markRecommendationsStale(userId);
  const [entry, watch, remaining] = await Promise.all([loadQuickLogEntry(userId, mediaId), loadQuickLogWatch(userId, mediaId), loadQuickLogWatchSessions(userId, mediaId)]);
  return { entry, watch, sessions: remaining };
}

function updateEntryFromSavedRow(userId: string, mediaId: number, row: ListEntryRow) {
  metaCache.set(entryCacheKey(userId, mediaId), metaFrom(row));
  const cached = getCachedQuickLogEntry(userId, mediaId);
  if (!cached) return;
  const entry = { ...cached, status: appStatus(row.status), score: entryScore(row.score), episodes: row.progress ?? cached.episodes };
  rememberEntry(userId, mediaId, entry, false, row.progressVolumes ?? undefined);
  saveEntrySnapshot(userId, mediaId, entry);
}

// --- the whole library ---------------------------------------------------------------------------------------------------

/**
 * The member's whole library (anime then manga, most recently updated first), fresh from AniList. Callers that ask
 * while a load is already running share it.
 */
export async function loadQuickLogLibrary(userId: string, options: { persist?: boolean; priority?: GqlOptions["priority"]; force?: boolean } = {}): Promise<Anime[]> {
  if (options.persist === false && getActiveQuickLogUserId() !== userId) memoryOnlyLibraries.add(userId);
  const generation = libraryGeneration;
  if (!options.force) {
    const saved = getCachedQuickLogLibrary(userId) ?? (options.persist === false ? null : await readCachedQuickLogLibrary(userId));
    if (saved && libraryIsFresh(userId)) return saved;
  }
  if (generation !== libraryGeneration) return [];
  const running = libraryLoads.get(userId);
  if (running) return running;
  const load = fetchLibrary(userId, generation, options.priority, options.force)
    .finally(() => { if (libraryLoads.get(userId) === load) libraryLoads.delete(userId); });
  libraryLoads.set(userId, load);
  return load;
}

async function fetchLibrary(userId: string, generation: number, priority: GqlOptions["priority"], force?: boolean, retries = 0): Promise<Anime[]> {
  const memberId = Number(userId);
  if (!Number.isInteger(memberId)) return [];
  const revision = libraryRevisions.get(userId);
  const { anime, manga, favouriteAnime, favouriteManga } = typeof fetchLibraryBundle === "function"
    ? await fetchLibraryBundle(memberId, undefined, priority, force)
    : await Promise.all([
        fetchListCollection(memberId, "anime", undefined, priority, force),
        fetchListCollection(memberId, "manga", undefined, priority, force),
        fetchFavouriteIds(memberId, "anime", undefined, priority, force).catch(() => null),
        fetchFavouriteIds(memberId, "manga", undefined, priority, force).catch(() => null),
      ]).then(([a, m, fa, fm]) => ({ anime: a, manga: m, favouriteAnime: fa, favouriteManga: fm }));
  const follows = await followedShows(userId);
  if (generation !== libraryGeneration) return [];
  const favourites = new Set([...(favouriteAnime ?? []), ...(favouriteManga ?? [])]);
  rememberMedia([...anime, ...manga].map((entry) => entry.media));
  const rows = [...anime, ...manga].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const listed = new Set(rows.map((row) => row.mediaId));
  const unlisted = [...favourites].filter((id) => !listed.has(id));
  const extra = unlisted.length ? await import("./anilist/media-cache").then(({ getMedia }) => getMedia(unlisted)).catch(() => null) : null;
  if (generation !== libraryGeneration) return [];
  if (revision !== libraryRevisions.get(userId)) {
    if (force && retries < 1) return fetchLibrary(userId, generation, priority, true, retries + 1);
    return libraryCache.get(userId) ?? fetchLibrary(userId, generation, priority, force, retries + 1);
  }
  const prefix = `${userId}:`;
  for (const key of metaCache.keys()) {
    if (key.startsWith(prefix)) metaCache.delete(key);
  }
  const library: Anime[] = rows.map((row) => {
    const title = mediaToAnime(row.media);
    const status = appStatus(row.status);
    const key = entryCacheKey(userId, row.mediaId);
    const knownFavourites = title.kind === "manga" ? favouriteManga : favouriteAnime;
    const favorite = knownFavourites ? favourites.has(row.mediaId) : Boolean(entryCache.get(key)?.favorite);
    const entry: QuickLogEntry = { score: entryScore(row.score), status, favorite, episodes: row.progress ?? 0, following: follows.includes(row.mediaId) };
    entryCache.set(key, entry);
    metaCache.set(key, metaFrom(row));
    if (knownFavourites) entryCheckedAt.set(key, Date.now());
    else entryCheckedAt.delete(key);
    return {
      ...title,
      score: entry.score,
      status: libraryStatus(status),
      watched: status === "completed" && title.episodes > 0 ? title.episodes : entry.episodes,
      volumesRead: status === "completed" && title.kind === "manga" && (title.volumes ?? 0) > 0 ? title.volumes : row.progressVolumes ?? undefined,
      favorite: entry.favorite,
      following: entry.following,
      listEntryId: row.id,
      rewatches: row.repeat ?? 0,
    };
  });
  // Favourites that are not on a list still belong in the library.
  for (const [id, title] of extra ?? []) {
    entryCache.set(entryCacheKey(userId, id), { ...emptyQuickLogEntry, favorite: true });
    library.push({ ...title, favorite: true, status: null, score: null, watched: 0 });
  }
  libraryCache.set(userId, library);
  libraryLoadedAt.set(userId, Date.now());
  persistLibrary(userId, library);
  return library;
}
