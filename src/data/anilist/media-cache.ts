import { type Anime } from "../anime";
import { gql } from "./client";
import { MEDIA_TASTE, mediaToAnime, type MediaRow } from "./media";

/**
 * Titles already fetched, by AniList id, for any screen to reuse. Lists, searches and charts all put what they
 * receive here (rememberMedia), so opening a title or hydrating a cover rarely costs another request. Titles
 * missing from memory are fetched 50 at a time (AniList's page size) with Page(media(id_in)).
 */
const titles = new Map<number, Anime>();
const pending = new Map<number, Promise<Anime | null>>();
let queue = new Set<number>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let waiters = new Map<number, ((anime: Anime | null) => void)[]>();

export function rememberMedia(rows: (MediaRow | Anime | null | undefined)[]): Anime[] {
  const out: Anime[] = [];
  for (const row of rows) {
    if (!row) continue;
    const anime = "community" in row ? row : mediaToAnime(row);
    const known = titles.get(anime.id);
    // Keep tags from a richer copy when a lighter fragment arrives later.
    const merged = known ? { ...known, ...anime, tags: anime.tags ?? known.tags, status: known.status, score: known.score } : anime;
    const clean: Anime = { ...merged, status: null, score: null, watched: 0, favorite: undefined, following: undefined, listEntryId: undefined };
    titles.set(anime.id, clean);
    out.push(anime);
  }
  return out;
}

export function cachedMedia(id: number): Anime | null { return titles.get(id) ?? null; }

/** Titles by id, from memory where possible. Missing ids that AniList does not know are left out. */
export async function getMedia(ids: number[], signal?: AbortSignal): Promise<Map<number, Anime>> {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  const found = new Map<number, Anime>();
  const missing: number[] = [];
  for (const id of unique) {
    const known = titles.get(id);
    if (known) found.set(id, known); else missing.push(id);
  }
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
  }).finally(() => pending.delete(id));
  pending.set(id, promise);
  return promise;
}

const BY_IDS = `query ($ids: [Int], $page: Int) { Page(page: $page, perPage: 50) { media(id_in: $ids) { ${MEDIA_TASTE} } } }`;

async function flush() {
  flushTimer = null;
  const ids = [...queue];
  const resolvers = waiters;
  queue = new Set();
  waiters = new Map();
  for (let index = 0; index < ids.length; index += 50) {
    const batch = ids.slice(index, index + 50);
    try {
      const data = await gql<{ Page: { media: MediaRow[] | null } | null }>(BY_IDS, { ids: batch, page: 1 });
      rememberMedia(data.Page?.media ?? []);
    } catch {
      // Left unresolved as null: the caller shows what it has.
    }
    for (const id of batch) for (const resolve of resolvers.get(id) ?? []) resolve(titles.get(id) ?? null);
  }
}

export function forgetMediaCache() { titles.clear(); }
