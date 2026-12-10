import { fetchAnimeDetail, type AnimeDetailData } from "./anime-detail";
import { createKeyedCache } from "./keyed-cache";
import { subscribeQuickLogChanges } from "./quick-log";

/** Reuse recently opened title pages across app launches. */
export const TITLE_FRESH_MS = 24 * 60 * 60_000;

// Eighty titles covers a wide browsing session; the least recently opened go first.
const details = createKeyedCache<AnimeDetailData>({ name: "title-detail", version: 4, ttlMs: TITLE_FRESH_MS, maxEntries: 80, persist: true });
const key = (id: number) => String(id);

class NotFound extends Error {}

async function fetchDetails(id: number): Promise<AnimeDetailData> {
  const detail = await fetchAnimeDetail(id);
  if (!detail) throw new NotFound();
  return detail;
}

/** The title's details, or null when there is no such title. */
export async function loadAnimeDetail(id: number): Promise<AnimeDetailData | null> {
  try {
    return await details.get(key(id), () => fetchDetails(id));
  } catch (cause) {
    if (cause instanceof NotFound) return null;
    throw cause;
  }
}

/** The held copy when it is fresh; otherwise fetched again and held. */
export async function refreshAnimeDetail(id: number, onMetadata?: (detail: AnimeDetailData) => void): Promise<AnimeDetailData | null> {
  let result: AnimeDetailData | null = null;
  try {
    await details.paint(key(id), () => fetchDetails(id), (value) => { result = value; onMetadata?.(value); });
    return result;
  } catch (cause) {
    if (cause instanceof NotFound) return null;
    throw cause;
  }
}

/** What is held right now, for a screen's first paint. Never touches the network. */
export const peekAnimeDetail = (id: number): AnimeDetailData | null => details.peek(key(id))?.value ?? null;

/** The member rated or changed this title: AniList's distribution includes their score, so read it again next time. */
export function noteTitleChanged(id: number) {
  details.invalidate(key(id));
}

/** Signing out drops every held title page (they include the viewer's own score). */
export function forgetTitleDetails() { details.forget(); }

// Every save in Quick Log, from any screen, reaches here.
subscribeQuickLogChanges((_userId, id) => noteTitleChanged(id));

/** Hear when this title's held copy changes. Returns the unsubscribe. */
export function subscribeTitle(id: number, listener: () => void): () => void {
  const wanted = key(id);
  return details.subscribe((changed) => { if (changed === wanted) listener(); });
}
