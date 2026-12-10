import { createKeyedCache, type KeyedCache } from "../keyed-cache";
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
/** The chart moves by a few favourites an hour; six hours matches a slow-moving leaderboard. */
const CHARACTERS_CACHE_MS = 6 * 60 * 60_000;
type TopCharactersPage = { characters: ChartCharacter[]; hasMore: boolean };
let topCharactersCache: KeyedCache<TopCharactersPage> | null = null;
function getTopCharactersCache() {
  return (topCharactersCache ??= createKeyedCache<TopCharactersPage>({
    name: "top-characters",
    version: 1,
    ttlMs: CHARACTERS_CACHE_MS,
    maxEntries: 8,
    persist: true,
  }));
}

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

async function downloadTopCharacters(page: number, force: boolean): Promise<TopCharactersPage> {
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; characters: (CharacterRow | null)[] } }>(
    QUERY, { page, perPage: PAGE_SIZE }, { auth: false, cacheMs: force ? 0 : CHARACTERS_CACHE_MS, cacheTags: [] },
  );
  return {
    characters: data.Page.characters.flatMap((row) => row ? [mapCharacter(row)] : []),
    hasMore: data.Page.pageInfo.hasNextPage,
  };
}

/**
 * One page (50) of AniList's most favourited characters. Persisted on the device for six hours, so switching the chart
 * back and forth across visits asks AniList once.
 */
export async function fetchTopCharacters(page: number, force = false): Promise<TopCharactersPage> {
  const cache = getTopCharactersCache();
  const key = String(page);
  const saved = await cache.read(key).catch(() => null);
  if (!force && saved && cache.isFresh(saved)) return saved.value;
  try {
    if (!force) return await cache.load(key, () => downloadTopCharacters(page, false));
    const startedAt = Date.now();
    const result = await downloadTopCharacters(page, true);
    cache.write(key, result, startedAt);
    return result;
  } catch (cause) {
    if (!force && saved) return saved.value;
    throw cause;
  }
}
