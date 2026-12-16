import { type MediaKind } from "../anime";
import { AniListError, gql, mutate, type GqlOptions } from "./client";
import { scoreToRaw } from "../score-format";
import { MEDIA_TASTE, type FuzzyDate, type MediaRow } from "./media";

/**
 * A member's AniList list: the library. Besto Friendo keeps no copy anywhere but the phone; every change is a
 * SaveMediaListEntry on the member's own AniList account, so anilist.co and every other AniList app see it too.
 *
 * Scores are read in POINT_10_DECIMAL (0-10, one decimal; 0 means unscored; lossless, as AniList keeps whole raw
 * scores) and written as scoreRaw (0-100), snapped to the member's scoring system first (../score-format.ts), which
 * AniList accepts whatever score format the member picked on their profile.
 */

export type AniListStatus = "CURRENT" | "PLANNING" | "COMPLETED" | "DROPPED" | "PAUSED" | "REPEATING";

export type ListEntryRow = {
  id: number;
  mediaId: number;
  status: AniListStatus | null;
  score: number | null;
  progress: number | null;
  progressVolumes: number | null;
  repeat: number | null;
  private: boolean | null;
  notes: string | null;
  customLists: Record<string, boolean> | null;
  startedAt: FuzzyDate;
  completedAt: FuzzyDate;
  updatedAt: number | null;
  createdAt: number | null;
};

const ENTRY_FIELDS = `id mediaId status score(format: POINT_10_DECIMAL) progress progressVolumes repeat private notes customLists startedAt { year month day } completedAt { year month day } updatedAt createdAt`;
export const LIST_WRITE = ["library", "profile", "activity"] as const;
const FAVOURITE_WRITE = ["library", "profile"] as const;

export type ListEntryWithMedia = ListEntryRow & { media: MediaRow };

type ListCollectionSlice = {
  hasNextChunk: boolean | null;
  lists: { name: string; isCustomList: boolean; entries: ListEntryWithMedia[] | null }[] | null;
} | null;

type FavouriteConnection = {
  nodes: { id: number }[];
  pageInfo: { hasNextPage: boolean; lastPage?: number | null };
} | null;

const COLLECTION_QUERY = `query ($userId: Int, $type: MediaType, $chunk: Int) {
  MediaListCollection(userId: $userId, type: $type, chunk: $chunk, perChunk: 500, forceSingleCompletedList: true) {
    hasNextChunk
    lists { name isCustomList status entries { ${ENTRY_FIELDS} media { ${MEDIA_TASTE} } } }
  }
}`;

const BUNDLE_QUERY = `query ($userId: Int) {
  anime: MediaListCollection(userId: $userId, type: ANIME, chunk: 1, perChunk: 500, forceSingleCompletedList: true) {
    hasNextChunk
    lists { name isCustomList status entries { ${ENTRY_FIELDS} media { ${MEDIA_TASTE} } } }
  }
  manga: MediaListCollection(userId: $userId, type: MANGA, chunk: 1, perChunk: 500, forceSingleCompletedList: true) {
    hasNextChunk
    lists { name isCustomList status entries { ${ENTRY_FIELDS} media { ${MEDIA_TASTE} } } }
  }
  User(id: $userId) {
    favourites {
      anime(page: 1, perPage: 25) { nodes { id } pageInfo { hasNextPage lastPage } }
      manga(page: 1, perPage: 25) { nodes { id } pageInfo { hasNextPage lastPage } }
    }
  }
}`;

function foldCollection(byMedia: Map<number, ListEntryWithMedia>, collection: ListCollectionSlice) {
  for (const list of collection?.lists ?? []) {
    for (const entry of list.entries ?? []) {
      if (!entry?.media) continue;
      if (!byMedia.has(entry.mediaId) || !list.isCustomList) byMedia.set(entry.mediaId, entry);
    }
  }
}

async function fetchListChunks(
  userId: number, kind: MediaKind, startChunk: number, byMedia: Map<number, ListEntryWithMedia>,
  signal?: AbortSignal, priority?: GqlOptions["priority"], force?: boolean,
): Promise<ListEntryWithMedia[]> {
  for (let chunk = startChunk; chunk < 40; chunk++) {
    const data = await gql<{ MediaListCollection: ListCollectionSlice }>(
      COLLECTION_QUERY, { userId, type: kind === "manga" ? "MANGA" : "ANIME", chunk },
      { signal, priority, cacheMs: force ? 0 : undefined, keep: false, cacheTags: ["library"] },
    );
    const collection = data.MediaListCollection;
    foldCollection(byMedia, collection);
    if (!collection?.hasNextChunk) break;
  }
  return [...byMedia.values()];
}

/**
 * Every entry on a member's anime or manga list, one row per title (custom lists repeat titles, so they are
 * folded in rather than listed twice). AniList answers in chunks of up to 500 entries.
 */
export async function fetchListCollection(userId: number, kind: MediaKind, signal?: AbortSignal, priority?: GqlOptions["priority"], force?: boolean): Promise<ListEntryWithMedia[]> {
  return fetchListChunks(userId, kind, 1, new Map<number, ListEntryWithMedia>(), signal, priority, force);
}

export type LibraryBundle = {
  anime: ListEntryWithMedia[];
  manga: ListEntryWithMedia[];
  favouriteAnime: number[] | null;
  favouriteManga: number[] | null;
};

/**
 * Fetches chunk 1 of anime + manga lists and page 1 of anime + manga favourites in one aliased GraphQL query,
 * only paging further when AniList reports remaining chunks or favourite pages.
 */
export async function fetchLibraryBundle(userId: number, signal?: AbortSignal, priority?: GqlOptions["priority"], force?: boolean): Promise<LibraryBundle> {
  const data = await gql<{
    anime?: ListCollectionSlice;
    manga?: ListCollectionSlice;
    User?: { favourites?: { anime?: FavouriteConnection; manga?: FavouriteConnection } | null } | null;
  }>(BUNDLE_QUERY, { userId }, { signal, priority, cacheMs: force ? 0 : undefined, keep: false, cacheTags: ["library"] });

  const byAnime = new Map<number, ListEntryWithMedia>();
  const byManga = new Map<number, ListEntryWithMedia>();
  foldCollection(byAnime, data.anime ?? null);
  foldCollection(byManga, data.manga ?? null);

  const favAnimeConn = data.User?.favourites?.anime ?? null;
  const favMangaConn = data.User?.favourites?.manga ?? null;
  const favAnimeStart = (favAnimeConn?.nodes ?? []).map((node) => node.id);
  const favMangaStart = (favMangaConn?.nodes ?? []).map((node) => node.id);

  // Knowing how many favourites pages there are, the rest come in one request beside the rest of the list rather
  // than one page at a time (a member with 300 favourites has 12 pages of 25).
  const lastAnime = favAnimeConn?.pageInfo.hasNextPage ? favAnimeConn.pageInfo.lastPage : undefined;
  const lastManga = favMangaConn?.pageInfo.hasNextPage ? favMangaConn.pageInfo.lastPage : undefined;
  const together = typeof lastAnime === "number" || typeof lastManga === "number"
    ? fetchFavouritesAt(userId, { anime: typeof lastAnime === "number" ? lastAnime : 1, manga: typeof lastManga === "number" ? lastManga : 1 }, signal, priority, force).catch(() => null)
    : Promise.resolve(null);
  const [, , extraFavAnime, extraFavManga] = await Promise.all([
    data.anime?.hasNextChunk ? fetchListChunks(userId, "anime", 2, byAnime, signal, priority, force) : undefined,
    data.manga?.hasNextChunk ? fetchListChunks(userId, "manga", 2, byManga, signal, priority, force) : undefined,
    !favAnimeConn?.pageInfo.hasNextPage ? undefined
      : typeof lastAnime === "number" ? together.then((rest) => rest ? [...favAnimeStart, ...rest.anime] : null)
      : fetchFavouritePages(userId, "anime", 2, favAnimeStart, signal, priority, force).catch(() => null),
    !favMangaConn?.pageInfo.hasNextPage ? undefined
      : typeof lastManga === "number" ? together.then((rest) => rest ? [...favMangaStart, ...rest.manga] : null)
      : fetchFavouritePages(userId, "manga", 2, favMangaStart, signal, priority, force).catch(() => null),
  ]);

  return {
    anime: [...byAnime.values()],
    manga: [...byManga.values()],
    favouriteAnime: !favAnimeConn ? null : favAnimeConn.pageInfo.hasNextPage ? (extraFavAnime ?? null) : favAnimeStart,
    favouriteManga: !favMangaConn ? null : favMangaConn.pageInfo.hasNextPage ? (extraFavManga ?? null) : favMangaStart,
  };
}

const ENTRY_QUERY = `query ($mediaId: Int) {
  Media(id: $mediaId) { id type isFavourite mediaListEntry { ${ENTRY_FIELDS} } }
}`;

/** The signed-in member's entry for one title (null when it is not on their list), and whether it is a favourite. */
export async function fetchOwnEntry(mediaId: number, options: Pick<GqlOptions, "signal" | "cacheMs" | "priority"> = {}): Promise<{ entry: ListEntryRow | null; favourite: boolean; kind: MediaKind }> {
  const data = await gql<{ Media: { id: number; type: string | null; isFavourite: boolean; mediaListEntry: ListEntryRow | null } | null }>(ENTRY_QUERY, { mediaId }, { ...options, cacheTags: ["library"] });
  return { entry: data.Media?.mediaListEntry ?? null, favourite: Boolean(data.Media?.isFavourite), kind: data.Media?.type === "MANGA" ? "manga" : "anime" };
}

export type EntryChanges = {
  status?: AniListStatus | null;
  /** 0-10; null clears the score. */
  score?: number | null;
  progress?: number;
  progressVolumes?: number;
  repeat?: number;
  private?: boolean;
  notes?: string | null;
  customLists?: string[];
  startedAt?: { year: number | null; month: number | null; day: number | null } | null;
  completedAt?: { year: number | null; month: number | null; day: number | null } | null;
};

const SAVE_MUTATION = `mutation ($mediaId: Int, $status: MediaListStatus, $scoreRaw: Int, $progress: Int, $progressVolumes: Int, $repeat: Int, $private: Boolean, $notes: String, $customLists: [String], $startedAt: FuzzyDateInput, $completedAt: FuzzyDateInput) {
  SaveMediaListEntry(mediaId: $mediaId, status: $status, scoreRaw: $scoreRaw, progress: $progress, progressVolumes: $progressVolumes, repeat: $repeat, private: $private, notes: $notes, customLists: $customLists, startedAt: $startedAt, completedAt: $completedAt) { ${ENTRY_FIELDS} }
}`;

/** Only the fields in `changes` are sent, so nothing else on the entry is touched. */
export function entryVariables(mediaId: number, changes: EntryChanges): Record<string, unknown> {
  const variables: Record<string, unknown> = { mediaId };
  if (changes.status !== undefined && changes.status !== null) variables.status = changes.status;
  if (changes.score !== undefined) variables.scoreRaw = scoreToRaw(changes.score); // snapped to the member's scoring system
  if (changes.progress !== undefined) variables.progress = Math.max(0, Math.floor(changes.progress));
  if (changes.progressVolumes !== undefined) variables.progressVolumes = Math.max(0, Math.floor(changes.progressVolumes));
  if (changes.repeat !== undefined) variables.repeat = Math.max(0, Math.floor(changes.repeat));
  if (changes.private !== undefined) variables.private = changes.private;
  if (changes.notes !== undefined) variables.notes = changes.notes ?? "";
  if (changes.customLists !== undefined) variables.customLists = changes.customLists;
  // AniList clears a date when every part is null.
  if (changes.startedAt !== undefined) variables.startedAt = changes.startedAt ?? { year: null, month: null, day: null };
  if (changes.completedAt !== undefined) variables.completedAt = changes.completedAt ?? { year: null, month: null, day: null };
  return variables;
}

// --- batched list writes ----------------------------------------------------------------------------------------------
//
// Saves and removals that arrive together (a bulk edit from the library's select mode, the Rating Board) go to AniList
// as one aliased mutation of up to WRITE_BATCH entries instead of one request each, so a 200-title edit is 20 requests,
// not 200. A lone save waits only WRITE_WINDOW_MS for company. If AniList rejects one alias, the others that went
// through are kept and only the rejected ones are sent again on their own, so each gets its own answer.

export const WRITE_BATCH = 10;
const WRITE_WINDOW_MS = 16;
const VARIABLE_TYPES: Record<string, string> = {
  id: "Int", mediaId: "Int", status: "MediaListStatus", scoreRaw: "Int", progress: "Int", progressVolumes: "Int", repeat: "Int",
  private: "Boolean", notes: "String", customLists: "[String]", startedAt: "FuzzyDateInput", completedAt: "FuzzyDateInput",
};
export type BatchedListWrite = { kind: "save"; mediaId: number; changes: EntryChanges } | { kind: "delete"; entryId: number };
type ListWrite = BatchedListWrite & { resolve: (value: unknown) => void; reject: (cause: unknown) => void };
const waitingWrites: ListWrite[] = [];
let writeTimer: ReturnType<typeof setTimeout> | undefined;

function sendAlone(write: ListWrite): Promise<unknown> {
  return write.kind === "save"
    ? mutate<{ SaveMediaListEntry: ListEntryRow }>(SAVE_MUTATION, entryVariables(write.mediaId, write.changes), { invalidate: LIST_WRITE }).then((data) => data.SaveMediaListEntry)
    : mutate(`mutation ($id: Int) { DeleteMediaListEntry(id: $id) { deleted } }`, { id: write.entryId }, { invalidate: LIST_WRITE });
}

/** One mutation for the whole batch, each entry's variables named after its alias (w0_mediaId, w1_id, ...). */
export function batchedWriteRequest(writes: readonly BatchedListWrite[]) {
  const declarations: string[] = [];
  const fields: string[] = [];
  const variables: Record<string, unknown> = {};
  writes.forEach((write, index) => {
    const alias = `w${index}`;
    const own: Record<string, unknown> = write.kind === "save" ? entryVariables(write.mediaId, write.changes) : { id: write.entryId };
    const args = Object.entries(own).map(([name, value]) => {
      const variable = `${alias}_${name}`;
      variables[variable] = value;
      declarations.push(`$${variable}: ${VARIABLE_TYPES[name]}`);
      return `${name}: $${variable}`;
    });
    fields.push(write.kind === "save"
      ? `${alias}: SaveMediaListEntry(${args.join(", ")}) { ${ENTRY_FIELDS} }`
      : `${alias}: DeleteMediaListEntry(${args.join(", ")}) { deleted }`);
  });
  return { query: `mutation (${declarations.join(", ")}) { ${fields.join(" ")} }`, variables };
}

async function sendBatch(writes: ListWrite[]) {
  if (writes.length === 1) {
    sendAlone(writes[0]).then(writes[0].resolve, writes[0].reject);
    return;
  }
  const { query, variables } = batchedWriteRequest(writes);
  let answered: Record<string, unknown>;
  try {
    answered = await mutate<Record<string, unknown>>(query, variables, { invalidate: LIST_WRITE });
  } catch (cause) {
    // Offline, rate-limited, timed out or signed out: sending each one alone would only fail again, louder.
    if (!(cause instanceof AniListError) || cause.status === 0 || cause.status === 401 || cause.status === 408 || cause.status === 429 || cause.status >= 500) {
      for (const write of writes) write.reject(cause);
      return;
    }
    answered = cause.partialData ?? {};
  }
  for (const [index, write] of writes.entries()) {
    const value = answered[`w${index}`];
    if (value != null) write.resolve(value);
    else sendAlone(write).then(write.resolve, write.reject); // its own request gives its own error message
  }
}

function flushWrites() {
  if (writeTimer !== undefined) clearTimeout(writeTimer);
  writeTimer = undefined;
  while (waitingWrites.length) {
    // A title appears at most once per mutation, so two changes to it still land in order.
    const batch: ListWrite[] = [];
    const ids = new Set<string>();
    while (waitingWrites.length && batch.length < WRITE_BATCH) {
      const next = waitingWrites[0];
      const id = next.kind === "save" ? `m${next.mediaId}` : `e${next.entryId}`;
      if (ids.has(id)) break;
      ids.add(id);
      batch.push(waitingWrites.shift()!);
    }
    void sendBatch(batch);
  }
}

function queueWrite<T>(write: BatchedListWrite): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    waitingWrites.push({ ...write, resolve: resolve as (value: unknown) => void, reject });
    if (waitingWrites.length >= WRITE_BATCH) flushWrites();
    else writeTimer ??= setTimeout(flushWrites, WRITE_WINDOW_MS);
  });
}

export function saveEntry(mediaId: number, changes: EntryChanges): Promise<ListEntryRow> {
  return queueWrite<ListEntryRow>({ kind: "save", mediaId, changes });
}

export async function deleteEntry(entryId: number): Promise<void> {
  await queueWrite({ kind: "delete", entryId });
}

/**
 * Flips a favourite and reads the result from the mutation's own answer: the member's favourites as they stand after
 * it. Reading the title back instead (Media.isFavourite) answers from a cache for a while after a change, so it
 * reported the old state. Null when the answer cannot tell (more favourites than one page holds).
 */
async function flipFavourite(kind: MediaKind, mediaId: number): Promise<boolean | null> {
  const field = kind === "manga" ? "manga" : "anime";
  const data = await mutate<{ ToggleFavourite: Record<string, { nodes: { id: number }[]; pageInfo: { hasNextPage: boolean } } | null> | null }>(
    `mutation ($id: Int) { ToggleFavourite(${field}Id: $id) { ${field}(page: 1, perPage: 50) { nodes { id } pageInfo { hasNextPage } } } }`, { id: mediaId }, { invalidate: FAVOURITE_WRITE });
  const page = data.ToggleFavourite?.[field];
  if (!page) return null;
  if (page.nodes.some((node) => node.id === mediaId)) return true;
  return page.pageInfo.hasNextPage ? null : false;
}

/**
 * Sets a title's favourite to `want` and resolves to what AniList then holds. AniList only offers a toggle, so a toggle
 * made from a stale idea of the current state (liked or unliked on the website since) did the opposite of the tap.
 * When the toggle lands the wrong way, it is toggled back once.
 */
export async function setFavourite(kind: MediaKind, mediaId: number, want: boolean): Promise<boolean> {
  const first = await flipFavourite(kind, mediaId);
  if (first === null || first === want) return want;
  return (await flipFavourite(kind, mediaId)) ?? want;
}

/** A character's, staff member's or studio's favourite, set to `want` the same way as a title's: toggle, read the answer, undo once if wrong. */
export async function setPersonFavourite(kind: "character" | "staff" | "studio", id: number, want: boolean): Promise<boolean> {
  const field = kind === "character" ? "characters" : kind === "staff" ? "staff" : "studios";
  const flip = async () => {
    const data = await mutate<{ ToggleFavourite: Record<string, { nodes: { id: number }[]; pageInfo: { hasNextPage: boolean } } | null> | null }>(
      `mutation ($id: Int) { ToggleFavourite(${kind}Id: $id) { ${field}(page: 1, perPage: 50) { nodes { id } pageInfo { hasNextPage } } } }`, { id }, { invalidate: FAVOURITE_WRITE });
    const page = data.ToggleFavourite?.[field];
    if (!page) return null;
    if (page.nodes.some((node) => node.id === id)) return true;
    return page.pageInfo.hasNextPage ? null : false;
  };
  const first = await flip();
  if (first === null || first === want) return want;
  return (await flip()) ?? want;
}

export async function toggleCharacterFavourite(characterId: number): Promise<void> {
  await mutate(`mutation ($id: Int) { ToggleFavourite(characterId: $id) { characters(perPage: 1) { pageInfo { total } } } }`, { id: characterId }, { invalidate: FAVOURITE_WRITE });
}

/** AniList answers at most this many favourites fields in one request. */
const FAVOURITE_FIELDS_PER_REQUEST = 8;

/**
 * Favourites pages 2 to 9 (or each kind's last page, if sooner), each kind in one aliased request, sent together. AniList's
 * page count runs high (a member with 122 favourites can report 12 pages), so it only caps the request; a full page 9
 * carries on page by page.
 */
async function fetchFavouritesAt(
  userId: number, lastPages: { anime: number; manga: number },
  signal?: AbortSignal, priority?: GqlOptions["priority"], force?: boolean,
): Promise<{ anime: number[]; manga: number[] }> {
  const pages = (last: number) => Array.from({ length: Math.max(0, Math.min(last, FAVOURITE_FIELDS_PER_REQUEST + 1) - 1) }, (_, index) => index + 2);
  const fetchKind = async (field: "anime" | "manga"): Promise<number[]> => {
    const wanted = pages(lastPages[field]);
    if (!wanted.length) return [];
    const data = await gql<{ User: Record<string, Record<string, { nodes: { id: number }[] } | null> | null> | null }>(
      `query ($id: Int) { User(id: $id) { ${wanted.map((page) => `p${page}: favourites { ${field}(page: ${page}, perPage: 25) { nodes { id } } }`).join(" ")} } }`,
      { id: userId },
      { signal, priority, cacheMs: force ? 0 : undefined, cacheTags: ["library"] },
    );
    const byPage = wanted.map((page) => (data.User?.[`p${page}`]?.[field]?.nodes ?? []).map((node) => node.id));
    const ids = byPage.flat();
    const last = wanted.at(-1)!;
    // The page count can also run low, so a full last page always carries on.
    return byPage.at(-1)!.length >= 25 ? fetchFavouritePages(userId, field, last + 1, ids, signal, priority, force) : ids;
  };
  const [anime, manga] = await Promise.all([fetchKind("anime"), fetchKind("manga")]);
  return { anime, manga };
}

async function fetchFavouritePages(
  userId: number, kind: MediaKind, startPage: number, initialIds: number[],
  signal?: AbortSignal, priority?: GqlOptions["priority"], force?: boolean,
): Promise<number[]> {
  const ids = [...initialIds];
  const field = kind === "manga" ? "manga" : "anime";
  for (let page = startPage; page <= 10; page++) {
    const data = await gql<{ User: { favourites: Record<string, FavouriteConnection> | null } | null }>(
      `query ($id: Int, $page: Int) { User(id: $id) { favourites { ${field}(page: $page, perPage: 50) { nodes { id } pageInfo { hasNextPage } } } } }`,
      { id: userId, page },
      { signal, priority, cacheMs: force ? 0 : undefined, cacheTags: ["library"] },
    );
    const connection = data.User?.favourites?.[field];
    ids.push(...(connection?.nodes ?? []).map((node) => node.id));
    if (!connection?.pageInfo.hasNextPage) break;
  }
  return ids;
}

/** The ids of a member's favourite anime or manga, in their order. */
export async function fetchFavouriteIds(userId: number, kind: MediaKind, signal?: AbortSignal, priority?: GqlOptions["priority"], force?: boolean): Promise<number[]> {
  return fetchFavouritePages(userId, kind, 1, [], signal, priority, force);
}

// --- status mapping -------------------------------------------------------------------------------------------------

export type AppStatus = "plan" | "watching" | "completed" | "paused" | "dropped" | null;

export function appStatus(status: AniListStatus | null | undefined): AppStatus {
  switch (status) {
    case "CURRENT": case "REPEATING": return "watching";
    case "PLANNING": return "plan";
    case "COMPLETED": return "completed";
    case "PAUSED": return "paused";
    case "DROPPED": return "dropped";
    default: return null;
  }
}

/** A rewatch in progress stays REPEATING while the member keeps logging episodes. */
export function aniListStatus(status: AppStatus, previous?: AniListStatus | null): AniListStatus | null {
  switch (status) {
    case "watching": return previous === "REPEATING" ? "REPEATING" : "CURRENT";
    case "plan": return "PLANNING";
    case "completed": return "COMPLETED";
    case "paused": return "PAUSED";
    case "dropped": return "DROPPED";
    default: return null;
  }
}

/** AniList stores 0 for unscored. */
export const entryScore = (score: number | null | undefined) => score && score > 0 ? Math.round(score * 10) / 10 : null;
