import { gql } from "./client";
import { preferredTitle, type MediaRow } from "./media";

/** A character in Home's Top Characters chart: AniList's most favourited characters. */
export type ChartCharacter = {
  id: number;
  name: string;
  nativeName: string | null;
  image: string | null;
  favourites: number;
  isFavourite: boolean;
  siteUrl: string;
  /** The character's best-known title, which their row opens. */
  media: { id: number; kind: "anime" | "manga"; title: string } | null;
};

type CharacterRow = {
  id: number;
  name?: { full?: string | null; native?: string | null; userPreferred?: string | null } | null;
  image?: { large?: string | null; medium?: string | null } | null;
  favourites?: number | null;
  isFavourite?: boolean | null;
  siteUrl: string;
  media?: { nodes?: ({ id: number; type?: string | null; title?: MediaRow["title"] } | null)[] | null } | null;
};

const PAGE_SIZE = 50;
/** The chart moves by a few favourites an hour; fifteen minutes matches the title charts. */
const CHARACTERS_CACHE_MS = 15 * 60_000;

const QUERY = `query ($page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage }
    characters(sort: [FAVOURITES_DESC]) {
      id name { full native userPreferred } image { large medium } favourites isFavourite siteUrl
      media(sort: [POPULARITY_DESC], perPage: 1) { nodes { id type title { romaji english native userPreferred } } }
    }
  }
}`;

export function mapCharacter(row: CharacterRow): ChartCharacter {
  const top = row.media?.nodes?.find(Boolean) ?? null;
  return {
    id: row.id,
    name: row.name?.userPreferred?.trim() || row.name?.full?.trim() || "Character",
    nativeName: row.name?.native?.trim() || null,
    image: row.image?.large ?? row.image?.medium ?? null,
    favourites: row.favourites ?? 0,
    isFavourite: Boolean(row.isFavourite),
    siteUrl: row.siteUrl,
    media: top ? { id: top.id, kind: top.type === "MANGA" ? "manga" : "anime", title: preferredTitle(top.title ?? null) } : null,
  };
}

/**
 * One page (50) of AniList's most favourited characters. One request a page, kept for fifteen minutes by the client's
 * read cache, so switching the chart back and forth asks AniList once.
 */
export async function fetchTopCharacters(page: number, force = false): Promise<{ characters: ChartCharacter[]; hasMore: boolean }> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; characters: (CharacterRow | null)[] } }>(
    QUERY, { page, perPage: PAGE_SIZE }, { cacheMs: force ? 0 : CHARACTERS_CACHE_MS },
  );
  return {
    characters: data.Page.characters.flatMap((row) => row ? [mapCharacter(row)] : []),
    hasMore: data.Page.pageInfo.hasNextPage,
  };
}
