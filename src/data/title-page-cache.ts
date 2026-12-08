import { fetchAnimeDetail, type AnimeDetailData } from "./anime-detail";
import { createKeyedCache } from "./keyed-cache";
import { subscribeQuickLogChanges } from "./quick-log";

/** Title pages are held for ten minutes in memory; nothing here is written to the device. */
export const TITLE_FRESH_MS = 10 * 60_000;

// Thirty titles is a long browsing session; the least recently opened go first.
const details = createKeyedCache<AnimeDetailData>({ name: "title-detail", version: 3, ttlMs: TITLE_FRESH_MS, maxEntries: 30 });
const key = (id: number) => String(id);

class NotFound extends Error {}

/** The title's details, or null when there is no such title. */
export async function loadAnimeDetail(id: number): Promise<AnimeDetailData | null> {
  try {
    return await details.get(key(id), async () => {
      const value = await fetchAnimeDetail(id);
      if (!value) throw new NotFound();
      return value;
    });
  } catch (cause) {
    if (cause instanceof NotFound) return null;
    throw cause;
  }
}

/** The held copy when it is fresh; otherwise fetched again and held. */
export async function refreshAnimeDetail(id: number, onMetadata?: (detail: AnimeDetailData) => void): Promise<AnimeDetailData | null> {
  const held = details.peek(key(id));
  if (held && Date.now() - held.at < TITLE_FRESH_MS) return held.value;
  const value = await fetchAnimeDetail(id, onMetadata);
  if (value) details.write(key(id), value);
  else details.invalidate(key(id));
  return value;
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
