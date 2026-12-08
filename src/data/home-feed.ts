import AsyncStorage from "@react-native-async-storage/async-storage";
import { auth } from "./auth";
import { matchesAnimeFormat, type Anime } from "./anime";
import { getCachedQuickLogLibrary, loadQuickLogEntry, loadQuickLogLibrary, saveQuickLogEntry, type QuickLogEntry } from "./quick-log";
import { fetchCatalogRows } from "./catalog-api";
import { readSavedCatalog, CATALOG_MAX_AGE_MS } from "./catalog-cache";
import { readDeviceCache, writeDeviceCache } from "./device-cache";
import { markRecommendationsStale, readRecommendationsEntry, recommendationsFresh, recommendationsRevision, writeRecommendationsEntry } from "./recommendation-cache";
import { sortAiringOptions, upcomingLabel } from "./airing-options";
import { gql } from "./anilist/client";
import { MEDIA_CARD, MEDIA_TASTE, fuzzyToIso, mediaToAnime, type MediaRow } from "./anilist/media";
import { rememberMedia } from "./anilist/media-cache";
import { ARCHETYPE_BY_AXIS, loadBestoProfile, rankRecommendations, type BestoType, type RecommendationCandidate } from "./besto-type";

/**
 * Home's data, all from AniList and worked out on the phone: the airing row for shows you follow, recommendations
 * (besto-type/engine.ts ranks them), the season's anime and the "follow airing shows" list.
 */

async function signedInUser(): Promise<string | null> {
  const { data } = await auth.getSession();
  return data.session?.user.id ?? null;
}

async function library(userId: string): Promise<Anime[]> {
  return getCachedQuickLogLibrary(userId) ?? await loadQuickLogLibrary(userId, { persist: true });
}

// --- catalog ------------------------------------------------------------------------------------------------------

/** AniList's most popular anime, kept on the phone (catalog-api.ts). */
export const fetchPublicRows = (force = false, signal?: AbortSignal): Promise<Anime[]> => fetchCatalogRows(signal, force);

export async function readCachedPublicAnimeCatalog(): Promise<Anime[] | null> {
  const saved = await readSavedCatalog();
  if (!saved || Date.now() - saved.at >= CATALOG_MAX_AGE_MS) return null;
  return saved.rows as Anime[];
}

export async function fetchPublicAnimeCatalog(force = false, signal?: AbortSignal): Promise<Anime[]> {
  return fetchCatalogRows(signal, force);
}

export function currentAnimeSeason(date = new Date()) {
  const seasons = ["Winter", "Spring", "Summer", "Fall"] as const;
  return { season: seasons[Math.floor(date.getMonth() / 3)], year: date.getFullYear() };
}

// --- airing row ---------------------------------------------------------------------------------------------------

export type AiringStory = {
  key: string;
  id: number;
  title: string;
  cover?: string;
  kind: "aired" | "upcoming";
  episode: number | null;
  nextAt: string | null;
  highlight: boolean;
  sortAt: number;
};

/**
 * The schedule row: aired episodes you have not opened yet first (still in release order), then the ones you have,
 * marked `seen` so they draw grayed out.
 */
export function visibleAiringStories(stories: AiringStory[], seenEpisodeKeys: Set<string>): (AiringStory & { seen: boolean })[] {
  const marked = stories.map((story) => ({ ...story, seen: story.kind === "aired" && seenEpisodeKeys.has(story.key) }));
  return [...marked.filter((story) => !story.seen), ...marked.filter((story) => story.seen)];
}

const scheduleCacheKey = (userId: string) => `schedule:${userId}`;

export async function readCachedFollowedAiring(): Promise<AiringStory[] | null> {
  const userId = await signedInUser();
  if (!userId) return null;
  const stored = await readDeviceCache<AiringStory[]>(scheduleCacheKey(userId));
  // JSON has no Infinity; an upcoming episode without a date is stored as null.
  return Array.isArray(stored) ? stored.map((story) => ({ ...story, sortAt: story.sortAt ?? Infinity })) : null;
}

const RELEASING_BY_IDS = `query ($ids: [Int], $page: Int) { Page(page: $page, perPage: 50) { media(id_in: $ids, status_in: [RELEASING, NOT_YET_RELEASED]) { ${MEDIA_CARD} } } }`;

/** Shows on your watching and planning lists that are airing or about to, with the latest and next episodes. */
export async function fetchFollowedAiring(): Promise<AiringStory[]> {
  const userId = await signedInUser();
  if (!userId) return [];
  const followed = (await library(userId)).filter((anime) => anime.kind !== "manga" && (anime.status === "watching" || anime.status === "planned") && (anime.airing || anime.unreleased));
  if (!followed.length) { writeDeviceCache(scheduleCacheKey(userId), []); return []; }
  const ids = followed.map((anime) => anime.id);
  const pages = await Promise.all(Array.from({ length: Math.ceil(ids.length / 50) }, (_, index) =>
    gql<{ Page: { media: MediaRow[] } }>(RELEASING_BY_IDS, { ids: ids.slice(index * 50, index * 50 + 50), page: 1 })));
  const titles = rememberMedia(pages.flatMap((page) => page.Page.media));
  const now = Date.now();
  const stories = titles.flatMap((anime): AiringStory[] => {
    const next = anime.nextEpisode;
    const nextAt = next ? new Date(next.airingAt * 1000).toISOString() : null;
    const common = { id: anime.id, title: anime.title, cover: anime.cover };
    const out: AiringStory[] = [];
    const aired = next ? next.episode - 1 : anime.airing ? anime.episodes || null : null;
    if (aired && aired > 0) {
      // AniList gives the next airing time; the last one was most likely a week before it.
      const airedAt = Math.min(now, next ? next.airingAt * 1000 - 7 * 86_400_000 : now - 86_400_000);
      out.push({ ...common, key: `${anime.id}:aired:${aired}`, kind: "aired", episode: aired, nextAt: null, highlight: true, sortAt: airedAt });
    }
    if (next || anime.unreleased) out.push({
      ...common, key: `${anime.id}:upcoming:${next?.episode ?? 1}`, kind: "upcoming", episode: next?.episode ?? 1, nextAt,
      highlight: Boolean(next && next.airingAt * 1000 - now <= 86_400_000), sortAt: next ? next.airingAt * 1000 : Infinity,
    });
    return out;
  });
  const grouped = new Map<number, AiringStory[]>();
  for (const story of stories) grouped.set(story.id, [...(grouped.get(story.id) ?? []), story]);
  const upcomingTime = (group: AiringStory[]) => group.find((story) => story.kind === "upcoming")?.sortAt ?? Infinity;
  const result = [...grouped.values()].sort((a, b) => upcomingTime(a) - upcomingTime(b)).slice(0, 12).flat().sort((a, b) => a.sortAt - b.sortAt);
  writeDeviceCache(scheduleCacheKey(userId), result);
  return result;
}

// --- recommendations ----------------------------------------------------------------------------------------------

export type HomeRecommendation = {
  anime: Anime;
  reason: string;
  reasons: string[];
  confidence: "strong" | "good" | "exploratory" | null;
  personalized: boolean;
  /** What the engine thinks the member would score it, 1-10. */
  predicted?: number | null;
};

export type RecommendationFilters = { format: string; genre: string };

/**
 * How far down the ranking the shuffle reaches. A pick's weight falls by e every 5 places, so the top pick is among
 * the first three cards about half the time.
 */
export const RECOMMENDATION_SHUFFLE_SPREAD = 5;
const RECOMMENDATION_POOL_SIZE = 50;

/** The member's local calendar day, "2026-11-10". The picks reshuffle once a day. */
export function recommendationDay(now = new Date()) {
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

/** A pull to refresh draws a new seed for the rest of the day; otherwise today's is kept so cards stay put. */
export function recommendationSeed(stored: string | undefined, now = new Date(), reshuffle = false) {
  const day = recommendationDay(now);
  if (reshuffle) return day + "#" + Math.random().toString(36).slice(2, 10);
  return stored === day || stored?.startsWith(day + "#") ? stored : day;
}

/** A stable number in (0, 1) for a seed and a title. FNV-1a, then a murmur finalizer. */
function seededUnit(seed: string, id: number) {
  let hash = 0x811c9dc5;
  const text = seed + ":" + id;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  hash ^= hash >>> 16;
  return ((hash >>> 0) + 0.5) / 4294967296;
}

/** Reorders the ranked picks with the seed, favouring the top. Only reorders. */
export function shuffleRecommendations<T extends { anime: { id: number } }>(ranked: readonly T[], seed: string): T[] {
  return ranked.map((item, rank) => ({ item, key: Math.log(seededUnit(seed, item.anime.id)) / Math.exp(-rank / RECOMMENDATION_SHUFFLE_SPREAD) }))
    .sort((a, b) => b.key - a.key).map(({ item }) => item);
}

// Titles the member said they are not interested in, kept on this phone.
const dismissedKey = (userId: string) => `besto:dismissed-recommendations:${userId}`;
async function readDismissed(userId: string): Promise<number[]> {
  try {
    const parsed: unknown = JSON.parse(await AsyncStorage.getItem(dismissedKey(userId)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is number => Number.isInteger(id)) : [];
  } catch { return []; }
}
async function writeDismissed(userId: string, ids: number[]) {
  await AsyncStorage.setItem(dismissedKey(userId), JSON.stringify(ids.slice(-500))).catch(() => undefined);
}

export async function readCachedHomeRecommendations(): Promise<HomeRecommendation[] | null> {
  const userId = await signedInUser();
  if (!userId) return null;
  const entry = await readRecommendationsEntry(userId);
  return entry ? shuffleRecommendations(entry.items, recommendationSeed(entry.seed)) : null;
}

const recommendationRequests = new Map<string, { revision: number; request: Promise<HomeRecommendation[]> }>();

/**
 * The member's picks. Worked out on the phone, but each run asks AniList for its community recommendations, so a
 * list made in the last few hours is reused. Anything that changes what the picks should be marks it stale
 * (recommendation-cache.ts). `force` skips the wait; `reshuffle` draws a new order.
 */
export async function fetchHomeRecommendations(options: { force?: boolean; reshuffle?: boolean; filters?: RecommendationFilters } = {}): Promise<HomeRecommendation[]> {
  const userId = await signedInUser();
  if (!userId) return filterPicks(await fetchGuestDiscovery(), options.filters);
  const revision = recommendationsRevision(userId);
  if (!options.force && !options.reshuffle) {
    const entry = await readRecommendationsEntry(userId);
    if (entry && recommendationsFresh(entry, Date.now()) && recommendationsRevision(userId) === revision) return filterPicks(shuffleRecommendations(entry.items, recommendationSeed(entry.seed)), options.filters);
  }
  const requestKey = JSON.stringify([userId, Boolean(options.reshuffle)]);
  const running = recommendationRequests.get(requestKey);
  if (running?.revision === revision) return filterPicks(await running.request, options.filters);
  const request = loadHomeRecommendations(userId, revision, options.reshuffle).finally(() => { recommendationRequests.delete(requestKey); });
  recommendationRequests.set(requestKey, { revision, request });
  return filterPicks(await request, options.filters);
}

function filterPicks(items: HomeRecommendation[], filters?: RecommendationFilters) {
  if (!filters) return items;
  // Search's format and genre filters belong to its Anime tab; a manga pick passes through for the Manga tab.
  return items.filter((item) => item.anime.kind === "manga" || matchesAnimeFormat(item.anime.type, filters.format) && (!filters.genre || item.anime.genres.includes(filters.genre)));
}

type RecommendationRow = { id: number; recommendations?: { nodes: ({ rating?: number | null; mediaRecommendation?: MediaRow | null } | null)[] } | null };
const RECS_FOR = `query ($ids: [Int]) { Page(perPage: 6) { media(id_in: $ids) { id recommendations(sort: RATING_DESC, perPage: 8) { nodes { rating mediaRecommendation { ${MEDIA_TASTE} } } } } } }`;

/**
 * Popular manga, the manga side's equivalent of the anime catalog: the pool manga picks are ranked from when a
 * member's manga list is too short to have community recommendations of its own. Two requests, kept on the phone
 * for a day, so it costs nothing on most visits.
 */
const MANGA_POOL_QUERY = `query ($page: Int) { Page(page: $page, perPage: 50) { media(type: MANGA, sort: POPULARITY_DESC, isAdult: false) { ${MEDIA_TASTE} } } }`;
const MANGA_POOL_KEY = "manga-pool:v1";
const MANGA_POOL_FRESH_MS = 24 * 60 * 60 * 1000;

async function fetchMangaPool(): Promise<Anime[]> {
  const saved = await readDeviceCache<{ at: number; rows: Anime[] }>(MANGA_POOL_KEY).catch(() => null);
  if (saved && Array.isArray(saved.rows) && saved.rows.length && Date.now() - saved.at < MANGA_POOL_FRESH_MS) return saved.rows;
  try {
    const pages = await Promise.all([1, 2].map((page) => gql<{ Page: { media: MediaRow[] } }>(MANGA_POOL_QUERY, { page }, { auth: false })));
    const rows = rememberMedia(pages.flatMap((page) => page.Page.media).filter((media) => !media.isAdult));
    if (rows.length) writeDeviceCache(MANGA_POOL_KEY, { at: Date.now(), rows });
    return rows;
  } catch {
    return saved?.rows ?? [];
  }
}

/** Of every PICK_PATTERN.length cards: two led by titles they liked, one by their Besto Type, one manga. */
const PICK_PATTERN = ["because", "because", "type", "manga"] as const;
const MANGA_POOL_SIZE = 16;

/**
 * Deals the ranked lists into one queue in PICK_PATTERN's rhythm, each list keeping its own order. A list that runs
 * dry gives its turn to the next, so a member with no manga still gets a full queue of anime.
 */
export function mixRecommendationLists<T>(lists: Record<(typeof PICK_PATTERN)[number], T[]>, limit: number): T[] {
  const queues = { because: [...lists.because], type: [...lists.type], manga: [...lists.manga] };
  const out: T[] = [];
  for (let turn = 0; out.length < limit && (queues.because.length || queues.type.length || queues.manga.length); turn++) {
    const order = PICK_PATTERN.slice(turn % PICK_PATTERN.length).concat(PICK_PATTERN.slice(0, turn % PICK_PATTERN.length));
    const kind = order.find((key) => queues[key].length);
    if (kind) out.push(queues[kind].shift()!);
  }
  return out;
}

async function loadHomeRecommendations(userId: string, revision: number, reshuffle = false): Promise<HomeRecommendation[]> {
  const [titles, dismissed, stored, profile, catalog, mangaPool] = await Promise.all([
    library(userId),
    readDismissed(userId),
    readRecommendationsEntry(userId).catch(() => null),
    loadBestoProfile(userId, { own: true }),
    fetchCatalogRows().catch(() => [] as Anime[]),
    fetchMangaPool(),
  ]);
  const seed = recommendationSeed(stored?.seed, new Date(), reshuffle);
  // The titles the member liked most are where AniList's community recommendations start from, anime and manga apart.
  const likedOf = (manga: boolean, limit: number) => titles.filter((anime) => (anime.kind === "manga") === manga && ((anime.score ?? 0) >= 7.5 || anime.favorite || (anime.score == null && anime.status === "completed")))
    .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || (b.score ?? 7) - (a.score ?? 7))
    .slice(0, limit);
  const likedAnime = likedOf(false, 12);
  const likedManga = likedOf(true, 6);
  const chunks = [likedAnime.slice(0, 6), likedAnime.slice(6, 12), likedManga].filter((chunk) => chunk.length);
  const pages = await Promise.all(chunks.map((chunk) => gql<{ Page: { media: RecommendationRow[] } }>(RECS_FOR, { ids: chunk.map((anime) => anime.id) }).catch(() => null)));
  const bySource = new Map<number, RecommendationCandidate & { title: Anime }>();
  for (const row of pages.flatMap((page) => page?.Page.media ?? [])) {
    for (const node of row.recommendations?.nodes ?? []) {
      const media = node?.mediaRecommendation;
      if (!media || media.isAdult) continue;
      const [anime] = rememberMedia([media]);
      const candidate = bySource.get(anime.id) ?? { title: anime, sources: [] };
      candidate.sources.push({ id: row.id, rating: node?.rating ?? 0 });
      bySource.set(anime.id, candidate);
    }
  }
  for (const anime of [...catalog, ...mangaPool]) if (!bySource.has(anime.id) && !anime.unreleased) bySource.set(anime.id, { title: anime, sources: [] });
  const hidden = new Set(dismissed);
  const candidates = [...bySource.values()].filter((candidate) => !hidden.has(candidate.title.id) && candidate.title.cover);
  const usable = (type: BestoType | null | undefined) => type && type.confidence !== "none" ? type : null;
  const animeType = usable(profile?.anime) ?? usable(profile?.overall) ?? null;
  const mangaType = usable(profile?.manga) ?? usable(profile?.overall) ?? null;
  const animeRanked = rankRecommendations(candidates.filter((candidate) => candidate.title.kind !== "manga"), titles, animeType, RECOMMENDATION_POOL_SIZE);
  const mangaRanked = rankRecommendations(candidates.filter((candidate) => candidate.title.kind === "manga"), titles, mangaType, MANGA_POOL_SIZE);
  // Type-led picks: the anime the ranking chose for how well they fit the member's Besto Type rather than for a
  // title they liked. Everything else on the anime side is a "because" pick (or popular, for a short list).
  const typeLed = animeRanked.filter((pick) => pick.reason.kind === "archetype");
  const mixed = mixRecommendationLists({ because: animeRanked.filter((pick) => pick.reason.kind !== "archetype"), type: typeLed, manga: mangaRanked }, RECOMMENDATION_POOL_SIZE + MANGA_POOL_SIZE);
  const byId = new Map(titles.map((anime) => [anime.id, anime]));
  const topAxes = (manga: boolean) => new Set(((manga ? mangaType : animeType)?.ranked ?? []).slice(0, 3).map((entry) => entry.archetype.axis));
  const strongAxes = { anime: topAxes(false), manga: topAxes(true) };
  const items: HomeRecommendation[] = mixed.flatMap((pick) => {
    const anime = bySource.get(pick.id)?.title;
    if (!anime) return [];
    const manga = anime.kind === "manga";
    const reasons: string[] = [];
    if (pick.reason.kind === "because") reasons.push(`Because you liked ${byId.get(pick.reason.sourceId)?.title ?? "a title on your list"}`);
    else if (pick.reason.kind === "archetype") reasons.push(`Fits your ${ARCHETYPE_BY_AXIS[pick.reason.axis].name} side`);
    else reasons.push(manga ? "Popular manga on AniList" : "Popular on AniList");
    // A pick led by something else still says when it lands on one of their three strongest archetypes.
    if (pick.reason.kind !== "archetype" && pick.fitAxis && strongAxes[manga ? "manga" : "anime"].has(pick.fitAxis)) reasons.push(`Fits your ${ARCHETYPE_BY_AXIS[pick.fitAxis].name} side`);
    if (pick.predicted != null) reasons.push(`We think you'd rate it ${pick.predicted.toFixed(1)}`);
    const others = (bySource.get(pick.id)?.sources ?? []).filter((source) => pick.reason.kind !== "because" || source.id !== pick.reason.sourceId);
    if (others.length) reasons.push(`Also recommended for ${others.length} more ${others.length === 1 ? "title" : "titles"} you ${manga ? "read" : "watched"}`);
    const confidence = pick.predicted == null ? "exploratory" as const : pick.predicted >= 8 ? "strong" as const : pick.predicted >= 7 ? "good" as const : "exploratory" as const;
    return [{ anime, reason: reasons[0], reasons, confidence, personalized: true, predicted: pick.predicted }];
  });
  writeRecommendationsEntry(userId, items, recommendationsRevision(userId) === revision ? Date.now() : 0, seed);
  return shuffleRecommendations(items, seed);
}

export async function applyRecommendationAction(item: HomeRecommendation, action: "watchlist" | "watched" | "remove"): Promise<QuickLogEntry | null> {
  const userId = await signedInUser();
  if (!userId) throw new Error("Sign in with AniList to save recommendations.");
  if (action === "remove") {
    await writeDismissed(userId, [...new Set([...await readDismissed(userId), item.anime.id])]);
    await markRecommendationsStale(userId, item.anime.id);
    return null;
  }
  const previous = await loadQuickLogEntry(userId, item.anime.id);
  const next = { ...previous, status: action === "watched" ? "completed" as const : "plan" as const,
    episodes: action === "watched" ? Math.max(previous.episodes, item.anime.episodes) : previous.episodes };
  await saveQuickLogEntry(userId, item.anime.id, previous, next, Boolean(item.anime.airing), item.anime.episodes);
  return previous;
}

export async function undoRecommendationAction(item: HomeRecommendation, action: "watchlist" | "watched" | "remove", previous: QuickLogEntry | null) {
  if (action === "remove") return undoRecommendationRemoval(item.anime.id);
  if (!previous) throw new Error("This recommendation action can no longer be undone.");
  const userId = await signedInUser();
  if (!userId) throw new Error("Sign in with AniList to undo this.");
  const current = await loadQuickLogEntry(userId, item.anime.id);
  await saveQuickLogEntry(userId, item.anime.id, current, { ...current, status: previous.status, episodes: previous.episodes }, Boolean(item.anime.airing), item.anime.episodes);
}

export async function undoRecommendationRemoval(mediaId: number) {
  const userId = await signedInUser();
  if (!userId) throw new Error("Sign in with AniList to restore recommendations.");
  await writeDismissed(userId, (await readDismissed(userId)).filter((id) => id !== mediaId));
  await markRecommendationsStale(userId);
}

/** Signed out: a varied pick of popular titles, a couple per genre. */
async function fetchGuestDiscovery(): Promise<HomeRecommendation[]> {
  const rows = (await fetchCatalogRows()).filter((anime) => anime.cover && !anime.unreleased);
  const picks: HomeRecommendation[] = [];
  const genreCounts = new Map<string, number>();
  const selected = new Set<number>();
  const pick = (anime: Anime, genre: string) => {
    picks.push({ anime, reason: `Explore ${genre}`, reasons: [`Explore ${genre}`], confidence: null, personalized: false });
    selected.add(anime.id);
  };
  for (const anime of rows) {
    const genre = anime.genres.find((value) => ["Fantasy", "Drama", "Comedy", "Romance", "Mystery", "Sci-Fi", "Sports", "Action", "Slice of Life"].includes(value)) || anime.genres[0] || "Anime";
    if ((genreCounts.get(genre) ?? 0) >= 2) continue;
    genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
    pick(anime, genre);
    if (picks.length === RECOMMENDATION_POOL_SIZE) return picks;
  }
  for (const anime of rows) {
    if (picks.length >= RECOMMENDATION_POOL_SIZE) break;
    if (!selected.has(anime.id)) pick(anime, anime.genres[0] || "Anime");
  }
  return picks;
}

// --- seasonal -----------------------------------------------------------------------------------------------------

export async function fetchSeasonalAnime(date = new Date()): Promise<Anime[]> {
  const { season, year } = currentAnimeSeason(date);
  return fetchSeasonalAnimeFor(season, year);
}

const seasonalCache = new Map<string, { at: number; items: Anime[] }>();
const SEASONAL_CACHE_MS = 10 * 60_000;
const SEASON_QUERY = `query ($season: MediaSeason, $year: Int, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(season: $season, seasonYear: $year, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${MEDIA_TASTE} } } }`;

/** A season's anime on AniList, most popular first (up to 150). */
export async function fetchSeasonalAnimeFor(season: Anime["season"], year: number, force = false): Promise<Anime[]> {
  const cacheKey = `${season} ${year}`;
  const cached = seasonalCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < SEASONAL_CACHE_MS) return cached.items;
  const rows: MediaRow[] = [];
  for (let page = 1; page <= 3; page++) {
    const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: MediaRow[] } }>(SEASON_QUERY, { season: String(season).toUpperCase(), year, page });
    rows.push(...data.Page.media);
    if (!data.Page.pageInfo.hasNextPage) break;
  }
  const items = rememberMedia(rows).filter((anime) => anime.cover);
  seasonalCache.set(cacheKey, { at: Date.now(), items });
  return items;
}

// --- follow airing shows ------------------------------------------------------------------------------------------

/** A title airing right now, as offered in the "follow airing shows" list. */
export type AiringOption = { id: number; title: string; cover?: string; episodes: number; nextEpisode: number | null; nextAt: string | null };
/** A show that has not started yet, with when it starts in words ("Premieres Oct 12", "Fall 2027", "Date TBA"). */
export type UpcomingOption = { id: number; title: string; cover?: string; episodes: number; when: string };
export type FollowState = "plan" | "watching";

/** "3d 4h", "5h 10m" or "12m" until `nextAt`, or "Time TBA" when the date is not known yet. */
export function airingCountdown(nextAt: string | null, now: number): string {
  const at = nextAt ? Date.parse(nextAt) : NaN;
  if (!Number.isFinite(at) || !Number.isFinite(now) || now <= 0) return "Time TBA";
  const remaining = Math.ceil(Math.max(0, at - now) / 60000);
  const days = Math.floor(remaining / 1440);
  const hours = Math.floor((remaining % 1440) / 60);
  const minutes = remaining % 60;
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

const STATUS_QUERY = `query ($status: MediaStatus, $page: Int) { Page(page: $page, perPage: 50) { media(status: $status, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${MEDIA_CARD} } } }`;

/** Every popular title airing now, the most popular announced ones, and which of them the member follows. */
export async function fetchAiringOptions(): Promise<{ shows: AiringOption[]; upcoming: UpcomingOption[]; followed: Map<number, FollowState> }> {
  const userId = await signedInUser();
  const [airingA, airingB, coming, titles] = await Promise.all([
    gql<{ Page: { media: MediaRow[] } }>(STATUS_QUERY, { status: "RELEASING", page: 1 }),
    gql<{ Page: { media: MediaRow[] } }>(STATUS_QUERY, { status: "RELEASING", page: 2 }),
    gql<{ Page: { media: MediaRow[] } }>(STATUS_QUERY, { status: "NOT_YET_RELEASED", page: 1 }),
    userId ? library(userId) : Promise.resolve([] as Anime[]),
  ]);
  const now = Date.now();
  const candidates = [...airingA.Page.media, ...airingB.Page.media].map((row) => {
    const anime = mediaToAnime(row);
    const next = row.nextAiringEpisode;
    const nextAt = next && next.airingAt * 1000 > now ? new Date(next.airingAt * 1000).toISOString() : null;
    const option: AiringOption = { id: anime.id, title: anime.title, cover: anime.cover, episodes: anime.episodes, nextEpisode: next?.episode ?? null, nextAt };
    return { option, nextAt, members: anime.popularity ?? 0 };
  });
  rememberMedia([...airingA.Page.media, ...airingB.Page.media, ...coming.Page.media]);
  const shows = sortAiringOptions(candidates).slice(0, 60).map((item) => item.option);
  const upcoming: UpcomingOption[] = coming.Page.media.map((row) => {
    const anime = mediaToAnime(row);
    return { id: anime.id, title: anime.title, cover: anime.cover, episodes: anime.episodes, when: upcomingLabel(fuzzyToIso(row.startDate ?? null), row.season ?? null, row.seasonYear ?? row.startDate?.year ?? null, now) };
  });
  const followed = new Map<number, FollowState>(titles.flatMap((anime): [number, FollowState][] =>
    anime.status === "watching" ? [[anime.id, "watching"]] : anime.status === "planned" ? [[anime.id, "plan"]] : []));
  return { shows, upcoming, followed };
}

/**
 * Follows an airing show (adds it to Planning, which puts it in the schedule row) or, for a show that is only
 * planned, unfollows it. A show being watched stays.
 */
export async function setAiringFollow(mediaId: number, follow: boolean, totalEpisodes: number): Promise<void> {
  const userId = await signedInUser();
  if (!userId) throw new Error("Sign in with AniList to follow shows.");
  const previous = await loadQuickLogEntry(userId, mediaId);
  if (follow) await saveQuickLogEntry(userId, mediaId, previous, { ...previous, status: "plan" }, true, totalEpisodes);
  else if (previous.status === "plan") await saveQuickLogEntry(userId, mediaId, previous, { ...previous, status: null }, true, totalEpisodes);
}
