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
export type SearchPage<T> = { items: T[]; hasMore: boolean; page: number };

const PAGE_SIZE = 30;
const titlePages = createKeyedCache<SearchPage<Anime>>({ name: "title-search", version: 1, ttlMs: 30 * 60_000, maxEntries: 24, persist: true });
export function forgetTitleSearches() { titlePages.forget(); }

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

/** AniList members whose name matches. */
export async function searchPeople(term: string, page = 1, signal?: AbortSignal): Promise<SearchPage<SearchPerson>> {
  if (!term.trim()) return { items: [], hasMore: false, page };
  const result = await searchUsers(term, page, signal);
  return { items: result.users.map((user) => ({ userId: user.id, username: user.name, avatarUrl: user.avatar })), hasMore: result.hasMore, page };
}
