import { type Anime } from "../anime";
import { gql } from "./client";
import { MEDIA_CARD, type MediaRow } from "./media";
import { rememberMedia } from "./media-cache";
import { createKeyedCache } from "../keyed-cache";

/** A member's public AniList profile, as their profile page shows it. */
export type UserProfile = {
  id: string;
  name: string;
  about: string;
  avatar: string | null;
  banner: string | null;
  siteUrl: string;
  createdAt: string | null;
  isFollowing: boolean;
  isFollower: boolean;
  followRequested: boolean;
  /** AniList supporter status: the badge AniList shows for people who donate to AniList. Null for everyone else. */
  donator: { tier: number; badge: string } | null;
  followers: number;
  following: number;
  anime: { count: number; episodes: number; minutes: number; meanScore: number | null };
  manga: { count: number; chapters: number; volumes: number; meanScore: number | null };
  favourites: { anime: Anime[]; manga: Anime[]; characters: FavouriteCharacter[]; staff: FavouriteStaff[]; studios: FavouriteStudio[] };
};

/** A favourite character, with the title their card opens. */
export type FavouriteCharacter = { id: number; name: string; image: string | null; mediaId: number | null; siteUrl: string | null };
/** A favourite staff member: a director, writer, mangaka or voice actor. AniList's page is where they open. */
export type FavouriteStaff = { id: number; name: string; image: string | null; role: string | null; siteUrl: string | null };
export type FavouriteStudio = { id: number; name: string; siteUrl: string | null };

type UserRow = {
  id: number; name: string; about?: string | null; avatar?: { large?: string | null } | null; bannerImage?: string | null; siteUrl: string; createdAt?: number | null;
  isFollowing?: boolean | null; isFollower?: boolean | null; isFollowRequested?: boolean | null;
  donatorTier?: number | null; donatorBadge?: string | null;
  statistics?: {
    anime?: { count: number; episodesWatched: number; minutesWatched: number; meanScore: number } | null;
    manga?: { count: number; chaptersRead: number; volumesRead: number; meanScore: number } | null;
  } | null;
  favourites?: {
    anime?: { nodes: (MediaRow | null)[] } | null;
    manga?: { nodes: (MediaRow | null)[] } | null;
    characters?: { nodes: ({ id: number; name?: { full?: string | null } | null; image?: { large?: string | null } | null; siteUrl?: string | null; media?: { nodes?: ({ id: number } | null)[] | null } | null } | null)[] } | null;
    staff?: { nodes: ({ id: number; name?: { full?: string | null } | null; image?: { large?: string | null } | null; primaryOccupations?: (string | null)[] | null; siteUrl?: string | null } | null)[] } | null;
    studios?: { nodes: ({ id: number; name: string; siteUrl?: string | null } | null)[] } | null;
  } | null;
};

const PROFILE_FIELDS = `
    id name about(asHtml: false) avatar { large } bannerImage siteUrl createdAt isFollowing isFollower isFollowRequested donatorTier donatorBadge
    statistics { anime { count episodesWatched minutesWatched meanScore } manga { count chaptersRead volumesRead meanScore } }
    favourites {
      anime(perPage: 25) { nodes { ${MEDIA_CARD} } }
      manga(perPage: 25) { nodes { ${MEDIA_CARD} } }
      characters(perPage: 25) { nodes { id name { full } image { large } siteUrl media(perPage: 1, sort: [POPULARITY_DESC]) { nodes { id } } } }
      staff(perPage: 25) { nodes { id name { full } image { large } primaryOccupations siteUrl } }
      studios(perPage: 25) { nodes { id name siteUrl } }
    }
`;

const COUNT_FIELDS = `
  followers: Page(perPage: 1) { pageInfo { total } followers(userId: $id) { id } }
  following: Page(perPage: 1) { pageInfo { total } following(userId: $id) { id } }
`;
const PROFILE_BY_ID = `query ($id: Int!) { User(id: $id) { ${PROFILE_FIELDS} } ${COUNT_FIELDS} }`;
const PROFILE_BY_NAME = `query ($name: String!) { User(name: $name) { ${PROFILE_FIELDS} } }`;
const COUNTS_QUERY = `query ($id: Int!) { ${COUNT_FIELDS} }`;
type CountsRow = Partial<Record<"followers" | "following", { pageInfo: { total: number | null } } | null>>;

const PROFILE_FRESH_MS = 15 * 60_000;
/**
 * Profiles from earlier visits, kept on the device too, so a profile opens with its header, counts and favourites
 * on screen while AniList is asked again. By id; `byName` remembers which id a name led to (memory only).
 */
const profiles = createKeyedCache<UserProfile>({ name: "user-profile", version: 2, ttlMs: PROFILE_FRESH_MS, maxEntries: 24, persist: true });
const byName = new Map<string, string>();

/** The profile held from the last visit, for a first paint. */
export function peekUserProfile(id: string): UserProfile | null {
  return profiles.peek(id)?.value ?? null;
}

/** The profile saved on this device from an earlier visit (memory first), or null. No network. */
export async function readSavedUserProfile(id: string): Promise<UserProfile | null> {
  return (await profiles.read(id).catch(() => null))?.value ?? null;
}

/** A member's profile by id (or by name when `byName`). Null when there is no such member. */
export async function fetchUserProfile(idOrName: string, options: { byName?: boolean; force?: boolean } = {}): Promise<UserProfile | null> {
  const cached = profiles.peek(options.byName ? byName.get(idOrName) ?? "" : idOrName);
  if (!options.force && cached && profiles.isFresh(cached)) return cached.value;
  const startedAt = Date.now();
  let data: CountsRow & { User: UserRow | null };
  const requestOptions = { cacheMs: options.force ? 0 : undefined, cacheTags: ["profile"] as const };
  try {
    data = await gql<CountsRow & { User: UserRow | null }>(options.byName ? PROFILE_BY_NAME : PROFILE_BY_ID,
      options.byName ? { name: idOrName } : { id: Number(idOrName) }, requestOptions);
  } catch (cause) {
    if (cause instanceof Error && /not found/i.test(cause.message)) return null;
    throw cause;
  }
  const row = data.User;
  if (!row) return null;
  const counts = options.byName ? await gql<CountsRow>(COUNTS_QUERY, { id: row.id }, requestOptions).catch(() => null) : data;
  const media = (nodes: (MediaRow | null)[] | undefined) => rememberMedia((nodes ?? []).filter((node): node is MediaRow => Boolean(node)));
  const anime = row.statistics?.anime;
  const manga = row.statistics?.manga;
  const profile: UserProfile = {
    id: String(row.id), name: row.name, about: row.about ?? "", avatar: row.avatar?.large ?? null, banner: row.bannerImage ?? null, siteUrl: row.siteUrl,
    createdAt: row.createdAt ? new Date(row.createdAt * 1000).toISOString() : null,
    isFollowing: Boolean(row.isFollowing), isFollower: Boolean(row.isFollower), followRequested: Boolean(row.isFollowRequested),
    donator: row.donatorTier && row.donatorTier > 0 ? { tier: row.donatorTier, badge: row.donatorBadge?.trim() || "Donator" } : null,
    followers: counts?.followers?.pageInfo.total ?? 0, following: counts?.following?.pageInfo.total ?? 0,
    anime: { count: anime?.count ?? 0, episodes: anime?.episodesWatched ?? 0, minutes: anime?.minutesWatched ?? 0, meanScore: anime?.meanScore ? anime.meanScore / 10 : null },
    manga: { count: manga?.count ?? 0, chapters: manga?.chaptersRead ?? 0, volumes: manga?.volumesRead ?? 0, meanScore: manga?.meanScore ? manga.meanScore / 10 : null },
    favourites: {
      anime: media(row.favourites?.anime?.nodes),
      manga: media(row.favourites?.manga?.nodes),
      characters: (row.favourites?.characters?.nodes ?? []).flatMap((node) => node ? [{ id: node.id, name: node.name?.full ?? "Character", image: node.image?.large ?? null, mediaId: node.media?.nodes?.find(Boolean)?.id ?? null, siteUrl: node.siteUrl ?? null }] : []),
      staff: (row.favourites?.staff?.nodes ?? []).flatMap((node) => node ? [{ id: node.id, name: node.name?.full ?? "Staff", image: node.image?.large ?? null, role: node.primaryOccupations?.find(Boolean) ?? null, siteUrl: node.siteUrl ?? null }] : []),
      studios: (row.favourites?.studios?.nodes ?? []).flatMap((node) => node ? [{ id: node.id, name: node.name, siteUrl: node.siteUrl ?? null }] : []),
    },
  };
  profiles.write(profile.id, profile, startedAt);
  if (options.byName) byName.set(idOrName, profile.id);
  return profile;
}

/** Updates the held copy after a follow, so returning to the profile shows it at once. */
export function patchUserProfile(id: string, change: Partial<UserProfile>) {
  profiles.patch(id, (profile) => ({ ...profile, ...change }));
}

export function forgetUserProfiles() { profiles.forget(); byName.clear(); }
