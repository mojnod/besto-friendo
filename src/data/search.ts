import { type Anime } from "./anime";
import { gql } from "./anilist/client";
import { MEDIA_CARD, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { searchUsers } from "./anilist/activity";
import type { MemberRowPerson } from "../components/member-row";

/** Search, straight against AniList: titles (anime or manga) and members. */
export type SearchPerson = MemberRowPerson;
export type SearchPage<T> = { items: T[]; hasMore: boolean; page: number };

const PAGE_SIZE = 30;

/** AniList title search, best match first. Adult titles are left out. */
export async function searchTitles(term: string, kind: "ANIME" | "MANGA", page = 1, signal?: AbortSignal): Promise<SearchPage<Anime>> {
  const search = term.trim();
  if (!search) return { items: [], hasMore: false, page };
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: (MediaRow | null)[] } }>(
    `query ($search: String, $type: MediaType, $page: Int) { Page(page: $page, perPage: ${PAGE_SIZE}) { pageInfo { hasNextPage } media(search: $search, type: $type, isAdult: false, sort: [SEARCH_MATCH, POPULARITY_DESC]) { ${MEDIA_CARD} } } }`,
    { search, type: kind, page },
    { signal },
  );
  return { items: rememberMedia(data.Page.media.filter((row): row is MediaRow => Boolean(row))), hasMore: data.Page.pageInfo.hasNextPage, page };
}

/** AniList members whose name matches. */
export async function searchPeople(term: string, page = 1, signal?: AbortSignal): Promise<SearchPage<SearchPerson>> {
  if (!term.trim()) return { items: [], hasMore: false, page };
  const result = await searchUsers(term, page, signal);
  return { items: result.users.map((user) => ({ userId: user.id, username: user.name, avatarUrl: user.avatar })), hasMore: result.hasMore, page };
}
