import type { Anime } from "../anime";
import { createKeyedCache, type KeyedCache } from "../keyed-cache";
import { gql } from "./client";
import { MEDIA_CARD, mediaToAnime, type MediaRow } from "./media";
import { rememberMedia } from "./media-cache";

/**
 * Character, staff and studio pages, and the cast and crew on a title page. Everything comes from AniList's public
 * API; each page is one request, and a list's next page is one more.
 */

export type PersonLink = { id: number; name: string; image: string | null };
export type FuzzyDay = { year: number | null; month: number | null; day: number | null } | null;

export type CastMember = { role: string; character: PersonLink; voiceActor: PersonLink | null };
export type CrewMember = { role: string; staff: PersonLink };
export type StudioLink = { id: number; name: string; main: boolean; animation: boolean };
export type TitleCredits = { cast: CastMember[]; crew: CrewMember[]; studios: StudioLink[] };

export type Appearance = { anime: Anime; role: string; with: PersonLink[] };
export type Paged<T> = { items: T[]; hasMore: boolean };

export type CharacterPage = {
  id: number; name: string; nativeName: string | null; alternative: string[]; image: string | null;
  description: string; facts: { label: string; value: string }[]; favourites: number; isFavourite: boolean; siteUrl: string;
  appearances: Paged<Appearance>;
};
export type StaffPage = {
  id: number; name: string; nativeName: string | null; image: string | null; description: string;
  facts: { label: string; value: string }[]; favourites: number; isFavourite: boolean; siteUrl: string;
  /** Characters voiced, newest-popular first, each with its title. */
  roles: Paged<Appearance>;
  /** Production credits (director, music, theme songs …). */
  credits: Paged<Appearance>;
};
export type StudioPage = { id: number; name: string; animation: boolean; favourites: number; isFavourite: boolean; siteUrl: string; titles: Paged<Anime> };

type NameRow = { full?: string | null; native?: string | null; userPreferred?: string | null; alternative?: (string | null)[] | null } | null;
type PersonRow = { id: number; name?: NameRow; image?: { large?: string | null; medium?: string | null } | null };
type PageInfo = { hasNextPage?: boolean | null } | null;

const PER_PAGE = 24;
const CACHE_MS = 30 * 60_000;

const ROLE_LABELS: Record<string, string> = { MAIN: "Main", SUPPORTING: "Supporting", BACKGROUND: "Background" };
const roleLabel = (role: string | null | undefined) => role ? ROLE_LABELS[role] ?? role : "";

export function personLink(row: PersonRow | null | undefined): PersonLink | null {
  if (!row?.id) return null;
  return { id: row.id, name: row.name?.userPreferred?.trim() || row.name?.full?.trim() || "Unknown", image: row.image?.large ?? row.image?.medium ?? null };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Feb 25, 1989", "Feb 25" or "1989", whatever AniList knows. */
export function fuzzyDayLabel(day: FuzzyDay): string | null {
  if (!day) return null;
  const month = day.month ? MONTHS[day.month - 1] : null;
  if (month && day.day) return day.year ? `${month} ${day.day}, ${day.year}` : `${month} ${day.day}`;
  if (month && day.year) return `${month} ${day.year}`;
  return day.year ? String(day.year) : null;
}

const facts = (pairs: [string, string | null | undefined][]) => pairs.flatMap(([label, value]) => value && value.trim() ? [{ label, value: value.trim() }] : []);

// ---- A title's cast and crew -------------------------------------------------------------------------------------

export const CREDITS_FIELDS = `
  characters(sort: [ROLE, RELEVANCE, ID], perPage: 12) { edges { role node { id name { full userPreferred } image { medium } } voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { id name { full userPreferred } image { medium } } } }
  staff(sort: [RELEVANCE, ID], perPage: 12) { edges { role node { id name { full userPreferred } image { medium } } } }
  studioCredits: studios { edges { isMain node { id name isAnimationStudio } } }`;
const CREDITS_QUERY = `query ($id: Int) { Media(id: $id) { ${CREDITS_FIELDS} } }`;

export type CreditsRow = {
  characters?: { edges?: ({ role?: string | null; node?: PersonRow | null; voiceActors?: (PersonRow | null)[] | null } | null)[] | null } | null;
  staff?: { edges?: ({ role?: string | null; node?: PersonRow | null } | null)[] | null } | null;
  studioCredits?: { edges?: ({ isMain?: boolean | null; node?: { id: number; name: string; isAnimationStudio?: boolean | null } | null } | null)[] | null } | null;
};

export function mapCredits(row: CreditsRow | null | undefined): TitleCredits {
  const cast = (row?.characters?.edges ?? []).flatMap((edge) => {
    const character = personLink(edge?.node);
    return character ? [{ role: roleLabel(edge?.role), character, voiceActor: personLink(edge?.voiceActors?.find(Boolean)) }] : [];
  });
  const crew = (row?.staff?.edges ?? []).flatMap((edge) => {
    const staff = personLink(edge?.node);
    return staff ? [{ role: edge?.role?.trim() || "Staff", staff }] : [];
  });
  const seen = new Set<number>();
  const studios = (row?.studioCredits?.edges ?? []).flatMap((edge) => edge?.node && !seen.has(edge.node.id) && seen.add(edge.node.id)
    ? [{ id: edge.node.id, name: edge.node.name, main: Boolean(edge.isMain), animation: Boolean(edge.node.isAnimationStudio) }] : [])
    .sort((a, b) => Number(b.main) - Number(a.main));
  return { cast, crew, studios };
}

export async function fetchTitleCredits(id: number): Promise<TitleCredits> {
  const data = await gql<{ Media: CreditsRow | null }>(CREDITS_QUERY, { id }, { cacheMs: CACHE_MS, cacheTags: [] });
  return mapCredits(data.Media);
}

// ---- Character ---------------------------------------------------------------------------------------------------

const CHARACTER_QUERY = `query ($id: Int, $page: Int, $perPage: Int) { Character(id: $id) {
  id name { full native userPreferred alternative } image { large } description(asHtml: false)
  gender age dateOfBirth { year month day } bloodType favourites isFavourite siteUrl
  media(sort: [POPULARITY_DESC], page: $page, perPage: $perPage) { pageInfo { hasNextPage }
    edges { characterRole node { ${MEDIA_CARD} } voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { id name { full userPreferred } image { medium } } } }
} }`;

type MediaEdges<E> = { pageInfo?: PageInfo; edges?: (E | null)[] | null } | null;
type CharacterRow = PersonRow & {
  description?: string | null; gender?: string | null; age?: string | null; dateOfBirth?: FuzzyDay; bloodType?: string | null;
  favourites?: number | null; isFavourite?: boolean | null; siteUrl: string;
  media?: MediaEdges<{ characterRole?: string | null; node?: MediaRow | null; voiceActors?: (PersonRow | null)[] | null }>;
};

function appearancesFrom<E extends { node?: MediaRow | null }>(edges: MediaEdges<E> | undefined, role: (edge: E) => string, people: (edge: E) => (PersonRow | null)[]): Paged<Appearance> {
  const rows = (edges?.edges ?? []).filter((edge): edge is E => Boolean(edge?.node));
  rememberMedia(rows.map((edge) => edge.node!));
  const byTitle = new Map<number, Appearance>();
  for (const edge of rows) {
    const anime = mediaToAnime(edge.node!);
    if (anime.isAdult) continue;
    const found = byTitle.get(anime.id);
    const withPeople = people(edge).flatMap((row) => { const link = personLink(row); return link ? [link] : []; });
    // A voice actor credited twice on one title (two characters) shows once, with both names.
    if (found) { found.with.push(...withPeople.filter((person) => !found.with.some((other) => other.id === person.id))); continue; }
    byTitle.set(anime.id, { anime, role: role(edge), with: withPeople });
  }
  return { items: [...byTitle.values()], hasMore: Boolean(edges?.pageInfo?.hasNextPage) };
}

export function mapCharacter(row: CharacterRow): CharacterPage {
  const link = personLink(row)!;
  return {
    id: row.id, name: link.name, nativeName: row.name?.native?.trim() || null,
    alternative: (row.name?.alternative ?? []).flatMap((name) => name?.trim() ? [name.trim()] : []),
    image: link.image, description: row.description?.trim() ?? "", favourites: row.favourites ?? 0, isFavourite: Boolean(row.isFavourite), siteUrl: row.siteUrl,
    facts: facts([["Birthday", fuzzyDayLabel(row.dateOfBirth ?? null)], ["Age", row.age], ["Gender", row.gender], ["Blood type", row.bloodType]]),
    appearances: appearancesFrom(row.media, (edge) => roleLabel(edge.characterRole), (edge) => (edge.voiceActors ?? []).slice(0, 1)),
  };
}

// The first page of every character, staff and studio page seen, persisted for 7 days so going back to one
// draws it at once without asking AniList again.
const PEOPLE_TTL_MS = 7 * 24 * 60 * 60_000;
let firstPagesCache: KeyedCache<CharacterPage | StaffPage | StudioPage> | null = null;
function getFirstPagesCache() {
  return (firstPagesCache ??= createKeyedCache<CharacterPage | StaffPage | StudioPage>({
    name: "people-pages",
    version: 1,
    ttlMs: PEOPLE_TTL_MS,
    maxEntries: 40,
    persist: true,
  }));
}
class NotFound extends Error {}

async function loadFirstPage<T extends CharacterPage | StaffPage | StudioPage>(
  key: string,
  fetcher: () => Promise<T | null>,
  warm: (value: T) => void,
): Promise<T | null> {
  const cache = getFirstPagesCache();
  const saved = await cache.read(key).catch(() => null);
  if (saved && cache.isFresh(saved)) {
    warm(saved.value as T);
    return saved.value as T;
  }
  try {
    return await cache.load(key, async () => {
      const value = await fetcher();
      if (!value) throw new NotFound();
      return value;
    }) as T;
  } catch (cause) {
    if (cause instanceof NotFound) return null;
    if (saved) {
      warm(saved.value as T);
      return saved.value as T;
    }
    throw cause;
  }
}

export const peekCharacter = (id: number) => (firstPagesCache?.peek(`character:${id}`)?.value as CharacterPage | undefined) ?? null;
export const peekStaff = (id: number) => (firstPagesCache?.peek(`staff:${id}`)?.value as StaffPage | undefined) ?? null;
export const peekStudio = (id: number) => (firstPagesCache?.peek(`studio:${id}`)?.value as StudioPage | undefined) ?? null;

/** Updates cached page 1 favourite state and count after a toggle so revisiting shows it at once. */
export function notePersonFavouriteChanged(kind: "character" | "staff" | "studio", id: number, isFavourite: boolean) {
  const key = `${kind}:${id}`;
  const cache = getFirstPagesCache();
  const update = (page: CharacterPage | StaffPage | StudioPage) => page.isFavourite === isFavourite
    ? page
    : { ...page, isFavourite, favourites: Math.max(0, page.favourites + (isFavourite ? 1 : -1)) };
  if (cache.peek(key)) {
    cache.patch(key, update);
  } else {
    void cache.read(key).then((saved) => {
      if (saved) cache.write(key, update(saved.value), saved.at);
    }).catch(() => undefined);
  }
}

export async function fetchCharacter(id: number, page = 1): Promise<CharacterPage | null> {
  const load = async () => {
    const data = await gql<{ Character: CharacterRow | null }>(CHARACTER_QUERY, { id, page, perPage: PER_PAGE }, { cacheMs: CACHE_MS, cacheTags: [] });
    return data.Character ? mapCharacter(data.Character) : null;
  };
  return page === 1
    ? loadFirstPage(`character:${id}`, load, (value) => { rememberMedia(value.appearances.items.map((item) => item.anime)); })
    : load();
}

// ---- Staff -------------------------------------------------------------------------------------------------------

const STAFF_QUERY = `query ($id: Int, $page: Int, $perPage: Int, $roles: Boolean!, $credits: Boolean!) { Staff(id: $id) {
  id name { full native userPreferred } image { large } description(asHtml: false)
  primaryOccupations gender dateOfBirth { year month day } dateOfDeath { year month day } yearsActive homeTown favourites isFavourite siteUrl
  characterMedia(sort: [POPULARITY_DESC], page: $page, perPage: $perPage) @include(if: $roles) { pageInfo { hasNextPage }
    edges { characterRole node { ${MEDIA_CARD} } characters { id name { full userPreferred } image { medium } } } }
  staffMedia(sort: [POPULARITY_DESC], page: $page, perPage: $perPage) @include(if: $credits) { pageInfo { hasNextPage }
    edges { staffRole node { ${MEDIA_CARD} } } }
} }`;

type StaffRow = PersonRow & {
  description?: string | null; primaryOccupations?: (string | null)[] | null; gender?: string | null;
  dateOfBirth?: FuzzyDay; dateOfDeath?: FuzzyDay; yearsActive?: (number | null)[] | null; homeTown?: string | null;
  favourites?: number | null; isFavourite?: boolean | null; siteUrl: string;
  characterMedia?: MediaEdges<{ characterRole?: string | null; node?: MediaRow | null; characters?: (PersonRow | null)[] | null }>;
  staffMedia?: MediaEdges<{ staffRole?: string | null; node?: MediaRow | null }>;
};

export function mapStaff(row: StaffRow): StaffPage {
  const link = personLink(row)!;
  const years = (row.yearsActive ?? []).filter((year): year is number => typeof year === "number");
  const active = years.length ? years.length > 1 ? `${years[0]}–${years[1]}` : `${years[0]}–present` : null;
  return {
    id: row.id, name: link.name, nativeName: row.name?.native?.trim() || null, image: link.image,
    description: row.description?.trim() ?? "", favourites: row.favourites ?? 0, isFavourite: Boolean(row.isFavourite), siteUrl: row.siteUrl,
    facts: facts([
      ["Occupation", (row.primaryOccupations ?? []).filter(Boolean).join(", ")], ["Birthday", fuzzyDayLabel(row.dateOfBirth ?? null)],
      ["Died", fuzzyDayLabel(row.dateOfDeath ?? null)], ["Years active", active], ["Hometown", row.homeTown], ["Gender", row.gender],
    ]),
    roles: appearancesFrom(row.characterMedia, (edge) => roleLabel(edge.characterRole), (edge) => edge.characters ?? []),
    credits: appearancesFrom(row.staffMedia, (edge) => edge.staffRole?.trim() || "Staff", () => []),
  };
}

/** A staff page, or the next page of one of its two lists (`list` says which; the first load asks for both). */
export async function fetchStaff(id: number, page = 1, list: "both" | "roles" | "credits" = "both"): Promise<StaffPage | null> {
  const load = async () => {
    const data = await gql<{ Staff: StaffRow | null }>(STAFF_QUERY, { id, page, perPage: PER_PAGE, roles: list !== "credits", credits: list !== "roles" }, { cacheMs: CACHE_MS, cacheTags: [] });
    return data.Staff ? mapStaff(data.Staff) : null;
  };
  return page === 1 && list === "both"
    ? loadFirstPage(`staff:${id}`, load, (value) => { rememberMedia([...value.roles.items, ...value.credits.items].map((item) => item.anime)); })
    : load();
}

// ---- Studio ------------------------------------------------------------------------------------------------------

const STUDIO_QUERY = `query ($id: Int, $page: Int, $perPage: Int) { Studio(id: $id) {
  id name isAnimationStudio favourites isFavourite siteUrl
  media(sort: [START_DATE_DESC], page: $page, perPage: $perPage) { pageInfo { hasNextPage } nodes { ${MEDIA_CARD} } }
} }`;

type StudioRow = { id: number; name: string; isAnimationStudio?: boolean | null; favourites?: number | null; isFavourite?: boolean | null; siteUrl: string; media?: { pageInfo?: PageInfo; nodes?: (MediaRow | null)[] | null } | null };

export function mapStudio(row: StudioRow): StudioPage {
  const nodes = (row.media?.nodes ?? []).filter((node): node is MediaRow => Boolean(node));
  rememberMedia(nodes);
  const seen = new Set<number>();
  const items = nodes.map(mediaToAnime).filter((anime) => !anime.isAdult && !seen.has(anime.id) && Boolean(seen.add(anime.id)));
  return {
    id: row.id, name: row.name, animation: Boolean(row.isAnimationStudio), favourites: row.favourites ?? 0, isFavourite: Boolean(row.isFavourite), siteUrl: row.siteUrl,
    titles: { items, hasMore: Boolean(row.media?.pageInfo?.hasNextPage) },
  };
}

export async function fetchStudio(id: number, page = 1): Promise<StudioPage | null> {
  const load = async () => {
    const data = await gql<{ Studio: StudioRow | null }>(STUDIO_QUERY, { id, page, perPage: PER_PAGE }, { cacheMs: CACHE_MS, cacheTags: [] });
    return data.Studio ? mapStudio(data.Studio) : null;
  };
  return page === 1
    ? loadFirstPage(`studio:${id}`, load, (value) => { rememberMedia(value.titles.items); })
    : load();
}
