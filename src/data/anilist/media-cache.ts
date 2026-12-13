import { type Anime } from "../anime";
import { createKeyedCache } from "../keyed-cache";
import { gql, onAniListForget } from "./client";
import { MEDIA_TASTE, mediaToAnime, type MediaRow } from "./media";

/**
 * Titles already fetched, by AniList id, for any screen to reuse. Lists, searches and charts all put what they
 * receive here (rememberMedia), so opening a title or hydrating a cover rarely costs another request. Titles
 * missing from memory or the device's recent-title cache are fetched 50 at a time with Page(media(id_in)).
 */
const titles = new Map<number, Anime>();
type MediaSnapshot = { anime: Anime; recommendations?: [number, number][] };
const MAX_RECENT_MEDIA = 250;
const PERSIST_DEBOUNCE_MS = 500;
const recent = createKeyedCache<MediaSnapshot>({ name: "recent-media", version: 1, ttlMs: 24 * 60 * 60_000, maxEntries: MAX_RECENT_MEDIA, persist: true });
let generation = 0;
const pending = new Map<number, Promise<Anime | null>>();
let queue = new Set<number>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let waiters = new Map<number, ((anime: Anime | null) => void)[]>();
let persistQueue = new Set<number>();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist() {
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => { void flushPersist(); }, PERSIST_DEBOUNCE_MS);
  (persistTimer as unknown as { unref?: () => void })?.unref?.();
}

async function flushPersist() {
  const started = generation;
  persistTimer = null;
  const ids = [...persistQueue];
  persistQueue = new Set();
  for (const id of ids) {
    if (started !== generation) return;
    const clean = titles.get(id);
    if (!clean) continue;
    const key = String(id);
    const saved = recent.peek(key) ?? await recent.read(key).catch(() => null);
    if (started !== generation) return;
    const stored = saved && recent.isFresh(saved) ? saved.value : null;
    const anime = stored?.anime.tags && !clean.tags ? { ...clean, tags: stored.anime.tags } : clean;
    recent.write(key, { anime, recommendations: stored?.recommendations });
  }
}

export function rememberMedia(rows: (MediaRow | Anime | null | undefined)[]): Anime[] {
  const out: Anime[] = [];
  let queuedPersist = false;
  for (const row of rows) {
    if (!row) continue;
    const anime = "community" in row ? row : mediaToAnime(row);
    const known = titles.get(anime.id);
    // Keep tags from a richer copy when a lighter fragment arrives later.
    const merged = known ? { ...known, ...anime, tags: anime.tags ?? known.tags, status: known.status, score: known.score } : anime;
    const clean: Anime = { ...merged, status: null, score: null, watched: 0, favorite: undefined, following: undefined, listEntryId: undefined, rewatches: undefined, volumesRead: undefined };
    titles.set(anime.id, clean);
    const held = recent.peek(String(anime.id));
    if (!held || !recent.isFresh(held) || (clean.tags && !held.value.anime.tags)) {
      persistQueue.delete(anime.id);
      persistQueue.add(anime.id);
      queuedPersist = true;
    }
    out.push(anime);
  }
  while (persistQueue.size > MAX_RECENT_MEDIA) {
    const oldest = persistQueue.values().next().value;
    if (oldest === undefined) break;
    persistQueue.delete(oldest);
  }
  if (queuedPersist && persistQueue.size) schedulePersist();
  return out;
}

// Match only known titles already in memory. Never send a post to search for names.
export function knownTitlesIn(text: string) {
  const matches: string[] = [];
  for (const { title } of titles.values()) {
    if (title.length >= 3 && text.includes(title)) matches.push(title);
    if (matches.length >= 50) break;
  }
  return matches;
}

export function cachedMedia(id: number): Anime | null { return titles.get(id) ?? null; }

/** Recommendation votes ride along with the existing title-detail request. */
export function rememberDetailedMedia(id: number, recommendations: [number, number][]) {
  const clean = titles.get(id);
  if (clean) {
    persistQueue.delete(id);
    recent.write(String(id), { anime: clean, recommendations });
  }
}

/** Last-known public metadata for local features such as score prediction. */
export async function readSavedMedia(id: number): Promise<MediaSnapshot | null> {
  return (await recent.read(String(id)).catch(() => null))?.value ?? null;
}

/** Resolve ids from memory, then storage, then AniList. */
export async function getMedia(ids: number[], signal?: AbortSignal): Promise<Map<number, Anime>> {
  const started = generation;
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  const found = new Map<number, Anime>();
  const need = unique.filter((id) => !titles.has(id));
  const saved = need.length ? await Promise.all(need.map((id) => recent.read(String(id)).catch(() => null))) : [];
  if (signal?.aborted || generation !== started) return found;
  saved.forEach((entry, index) => {
    if (!entry || !recent.isFresh(entry) || titles.has(need[index])) return;
    const anime = entry.value.anime;
    // A stale broadcast time should not be used to validate a progress update.
    if (anime.nextEpisode && anime.nextEpisode.airingAt * 1000 <= Date.now()) return;
    rememberMedia([anime]);
  });
  const missing = unique.filter((id) => {
    const anime = titles.get(id);
    if (anime) found.set(id, anime);
    return !anime;
  });
  const loaded = await Promise.all(missing.map((id) => requestOne(id)));
  if (signal?.aborted) return found;
  loaded.forEach((anime, index) => { if (anime) found.set(missing[index], anime); });
  return found;
}

export async function getOneMedia(id: number): Promise<Anime | null> {
  return (await getMedia([id])).get(id) ?? null;
}

function requestOne(id: number): Promise<Anime | null> {
  const running = pending.get(id);
  if (running) return running;
  const promise = new Promise<Anime | null>((resolve) => {
    waiters.set(id, [...(waiters.get(id) ?? []), resolve]);
    queue.add(id);
    // Requests made in the same moment (a screen of posters) go out together.
    flushTimer ??= setTimeout(flush, 16);
  }).finally(() => { if (pending.get(id) === promise) pending.delete(id); });
  pending.set(id, promise);
  return promise;
}

const BY_IDS = `query ($ids: [Int], $page: Int) { Page(page: $page, perPage: 50) { media(id_in: $ids) { ${MEDIA_TASTE} } } }`;

async function flush() {
  const started = generation;
  flushTimer = null;
  const ids = [...queue];
  const resolvers = waiters;
  queue = new Set();
  waiters = new Map();
  for (let index = 0; index < ids.length; index += 50) {
    const batch = ids.slice(index, index + 50);
    try {
      const missing = batch.filter((id) => !titles.has(id));
      if (missing.length && started === generation) {
        const data = await gql<{ Page: { media: MediaRow[] | null } | null }>(BY_IDS, { ids: missing, page: 1 }, { cacheTags: ["media-stats"] });
        if (started === generation) {
          for (const anime of rememberMedia(data.Page?.media ?? [])) {
            const key = String(anime.id);
            const saved = recent.peek(key)?.value;
            persistQueue.delete(anime.id);
            recent.write(key, { anime, recommendations: saved?.recommendations });
          }
        }
      }
    } catch {
      // Left unresolved as null: the caller shows what it has.
    }
    for (const id of batch) for (const resolve of resolvers.get(id) ?? []) resolve(started === generation ? titles.get(id) ?? null : null);
  }
}

export function forgetMediaCache() {
  generation++;
  titles.clear();
  recent.forget();
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = null;
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = null;
  persistQueue.clear();
  queue.clear();
  for (const resolvers of waiters.values()) for (const resolve of resolvers) resolve(null);
  waiters.clear();
  pending.clear();
}

if (typeof onAniListForget === "function") onAniListForget(forgetMediaCache);
