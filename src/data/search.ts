import { type Anime } from "./anime";
import { gql } from "./anilist/client";
import { MEDIA_CARD, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { searchUsers } from "./anilist/activity";
import { abortError, createKeyedCache } from "./keyed-cache";
import { currentUserId } from "./session";
import type { MemberRowPerson } from "../components/member-row";

/** Search, straight against AniList: titles (anime or manga) and members. */
export type SearchPerson = MemberRowPerson;
export type StudioSearchItem = { id: number; name: string; animation: boolean; favourites: number; shows: Anime[] };
export type SearchPage<T> = { items: T[]; hasMore: boolean; page: number };

const PAGE_SIZE = 30;
const titlePages = createKeyedCache<SearchPage<Anime>>({ name: "title-search", version: 1, ttlMs: 30 * 60_000, maxEntries: 24, persist: true });
const studioPages = createKeyedCache<SearchPage<StudioSearchItem>>({ name: "studio-search", version: 2, ttlMs: 30 * 60_000, maxEntries: 24, persist: true });
export function forgetTitleSearches() { titlePages.forget(); studioPages.forget(); }

type StudioSearchRow = {
  id: number;
  name: string;
  isAnimationStudio?: boolean | null;
  favourites?: number | null;
  media?: { nodes?: (MediaRow | null)[] | null } | null;
};

/** AniList title search, best match first. Adult titles are left out. */
export async function searchTitles(term: string, kind: "ANIME" | "MANGA", page = 1, signal?: AbortSignal, force = false): Promise<SearchPage<Anime>> {
  const search = term.trim();
  if (!search) return { items: [], hasMore: false, page };
  const viewer = currentUserId();
  const key = JSON.stringify([viewer, kind, search.toLowerCase(), page]);
  const saved = await titlePages.read(key);
  if (signal?.aborted || viewer !== currentUserId()) throw abortError();
  if (!force && saved && titlePages.isFresh(saved)) {
    rememberMedia(saved.value.items);
    return saved.value;
  }
  try {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: (MediaRow | null)[] } }>(
      `query ($search: String, $type: MediaType, $page: Int) { Page(page: $page, perPage: ${PAGE_SIZE}) { pageInfo { hasNextPage } media(search: $search, type: $type, isAdult: false, sort: [SEARCH_MATCH, POPULARITY_DESC]) { ${MEDIA_CARD} } } }`,
      { search, type: kind, page },
      { signal, cacheMs: force ? 0 : undefined, cacheTags: ["media-stats"] },
    );
    if (signal?.aborted || viewer !== currentUserId()) throw abortError();
    const result = { items: rememberMedia(data.Page.media), hasMore: data.Page.pageInfo.hasNextPage, page };
    titlePages.write(key, result);
    return result;
  } catch (cause) {
    if (force || !saved || signal?.aborted || viewer !== currentUserId()) throw cause;
    rememberMedia(saved.value.items);
    return saved.value;
  }
}

/** AniList studio search, best match first, with each studio's top shows for preview posters. */
export async function searchStudios(term: string, page = 1, signal?: AbortSignal, force = false): Promise<SearchPage<StudioSearchItem>> {
  const search = term.trim();
  if (!search) return { items: [], hasMore: false, page };
  const key = JSON.stringify([search.toLowerCase(), page]);
  const saved = await studioPages.read(key);
  if (signal?.aborted) throw abortError();
  if (!force && saved && studioPages.isFresh(saved)) {
    rememberMedia(saved.value.items.flatMap((studio) => studio.shows));
    return saved.value;
  }
  try {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; studios: (StudioSearchRow | null)[] } }>(
      `query ($search: String, $page: Int) { Page(page: $page, perPage: 20) { pageInfo { hasNextPage } studios(search: $search, sort: SEARCH_MATCH) { id name isAnimationStudio favourites media(sort: POPULARITY_DESC, perPage: 10) { nodes { ${MEDIA_CARD} } } } } }`,
      { search, page },
      { signal, auth: false, cacheMs: force ? 0 : undefined, cacheTags: [] },
    );
    if (signal?.aborted) throw abortError();
    const items: StudioSearchItem[] = (data.Page.studios ?? []).flatMap((studio) => {
      if (!studio) return [];
      const seen = new Set<number>();
      const shows = rememberMedia(studio.media?.nodes ?? []).filter((anime) => !anime.isAdult && !seen.has(anime.id) && Boolean(seen.add(anime.id))).slice(0, 6);
      return [{ id: studio.id, name: studio.name, animation: Boolean(studio.isAnimationStudio), favourites: studio.favourites ?? 0, shows }];
    });
    const result = { items, hasMore: Boolean(data.Page.pageInfo?.hasNextPage), page };
    studioPages.write(key, result);
    return result;
  } catch (cause) {
    if (force || !saved || signal?.aborted) throw cause;
    rememberMedia(saved.value.items.flatMap((studio) => studio.shows));
    return saved.value;
  }
}

/** AniList members whose name matches. */
export async function searchPeople(term: string, page = 1, signal?: AbortSignal): Promise<SearchPage<SearchPerson>> {
  if (!term.trim()) return { items: [], hasMore: false, page };
  const result = await searchUsers(term, page, signal);
  return { items: result.users.map((user) => ({ userId: user.id, username: user.name, avatarUrl: user.avatar })), hasMore: result.hasMore, page };
}
