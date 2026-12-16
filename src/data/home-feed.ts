import AsyncStorage from "@react-native-async-storage/async-storage";
import { auth } from "./auth";
import { matchesAnimeFormat, type Anime } from "./anime";
import { getCachedQuickLogLibrary, getFreshQuickLogEntry, loadQuickLogEntry, loadQuickLogLibrary, saveQuickLogEntry, type QuickLogEntry } from "./quick-log";
import { fetchCatalogRows } from "./catalog-api";
import { readSavedCatalog, CATALOG_MAX_AGE_MS } from "./catalog-cache";
import { readDeviceCache, writeDeviceCache } from "./device-cache";
import { createKeyedCache, type KeyedCache } from "./keyed-cache";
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

export async function followedAiringTitles(userId: string) {
  return (await library(userId)).filter((anime) => anime.kind !== "manga" && (anime.status === "watching" || anime.status === "planned") && (anime.airing || anime.unreleased));
}

/** Shows on your watching and planning lists that are airing or about to, with the latest and next episodes. */
export async function fetchFollowedAiring(): Promise<AiringStory[]> {
  const userId = await signedInUser();
  if (!userId) return [];
  // The library's media fragment already includes release status and the next episode.
  const titles = await followedAiringTitles(userId);
  const now = Date.now();
  const stories = titles.flatMap((anime): AiringStory[] => {
    const next = anime.nextEpisode;
    const nextAiring = next && next.airingAt * 1000 > now;
    const nextAt = nextAiring ? new Date(next.airingAt * 1000).toISOString() : null;
    const common = { id: anime.id, title: anime.title, cover: anime.cover };
    const out: AiringStory[] = [];
    const aired = next ? next.episode - Number(nextAiring) : anime.airing ? anime.episodes || null : null;
    if (aired && aired > 0) {
      // AniList gives the next airing time; the last one was most likely a week before it.
      const airedAt = next ? Math.min(now, next.airingAt * 1000 - (nextAiring ? 7 * 86_400_000 : 0)) : now - 86_400_000;
      out.push({ ...common, key: `${anime.id}:aired:${aired}`, kind: "aired", episode: aired, nextAt: null, highlight: true, sortAt: airedAt });
    }
    if (nextAiring || (!next && anime.unreleased)) out.push({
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
const dismissalWrites = new Map<string, Promise<void>>();
async function updateDismissed(userId: string, change: (ids: number[]) => number[]) {
  const write = (dismissalWrites.get(userId) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const ids = change(await readDismissed(userId));
    await AsyncStorage.setItem(dismissedKey(userId), JSON.stringify(ids.slice(-500)));
  });
  dismissalWrites.set(userId, write);
  try { await write; }
  finally { if (dismissalWrites.get(userId) === write) dismissalWrites.delete(userId); }
}

export async function readCachedHomeRecommendations(): Promise<HomeRecommendation[] | null> {
  const userId = await signedInUser();
  if (!userId) return null;
  const [entry, dismissed] = await Promise.all([readRecommendationsEntry(userId), readDismissed(userId)]);
  const hidden = new Set(dismissed);
  return entry ? shuffleRecommendations(entry.items.filter(({ anime }) => !hidden.has(anime.id)), recommendationSeed(entry.seed)) : null;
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
  const request = loadHomeRecommendations(userId, revision, options.reshuffle).finally(() => {
    if (recommendationRequests.get(requestKey)?.request === request) recommendationRequests.delete(requestKey);
  });
  recommendationRequests.set(requestKey, { revision, request });
  return filterPicks(await request, options.filters);
}

function filterPicks(items: HomeRecommendation[], filters?: RecommendationFilters) {
  if (!filters) return items;
  // Search's format and genre filters belong to its Anime tab; a manga pick passes through for the Manga tab.
  return items.filter((item) => item.anime.kind === "manga" || matchesAnimeFormat(item.anime.type, filters.format) && (!filters.genre || item.anime.genres.includes(filters.genre)));
}

type RecommendationRow = { id: number; recommendations?: { nodes: ({ rating?: number | null; mediaRecommendation?: MediaRow | null } | null)[] } | null };
const SEED_REC_FRESH_MS = 7 * 24 * 60 * 60_000;
let seedRecsCache: KeyedCache<RecommendationRow> | null = null;
function getSeedRecsCache() {
  return (seedRecsCache ??= createKeyedCache<RecommendationRow>({
    name: "seed-recs",
    version: 1,
    ttlMs: SEED_REC_FRESH_MS,
    maxEntries: 60,
    persist: true,
  }));
}
const REC_FIELDS = `id recommendations(sort: RATING_DESC, perPage: 8) { nodes { rating mediaRecommendation { ${MEDIA_TASTE} } } }`;

async function fetchSeedRecommendations(seedIds: number[]): Promise<RecommendationRow[]> {
  const unique = [...new Set(seedIds)];
  if (!unique.length) return [];
  const cache = getSeedRecsCache();
  const entries = await Promise.all(unique.map((id) => cache.read(String(id)).catch(() => null)));
  const rows: RecommendationRow[] = [];
  const staleById = new Map<number, RecommendationRow>();
  const missing: number[] = [];
  unique.forEach((id, index) => {
    const entry = entries[index];
    if (entry && cache.isFresh(entry)) rows.push(entry.value);
    else {
      missing.push(id);
      if (entry) staleById.set(id, entry.value);
    }
  });
  if (!missing.length) return rows;
  const chunks: number[][] = [];
  for (let i = 0; i < missing.length; i += 6) chunks.push(missing.slice(i, i + 6));
  const varDecls = chunks.map((_, index) => `$c${index}: [Int]`).join(", ");
  const selections = chunks.map((_, index) => `c${index}: Page(perPage: 6) { media(id_in: $c${index}) { ${REC_FIELDS} } }`).join("\n  ");
  const query = `query (${varDecls}) {\n  ${selections}\n}`;
  const variables = Object.fromEntries(chunks.map((chunk, index) => [`c${index}`, chunk]));
  const startedAt = Date.now();
  const data = await gql<Record<string, { media: RecommendationRow[] } | null | undefined>>(
    query,
    variables,
    { auth: false, priority: "background", cacheTags: [] },
  ).catch(() => null);
  if (!data) {
    for (const id of missing) {
      const stale = staleById.get(id);
      if (stale) rows.push(stale);
    }
    return rows;
  }
  const returned = new Map<number, RecommendationRow>();
  for (const page of Object.values(data)) {
    for (const row of page?.media ?? []) returned.set(row.id, row);
  }
  for (const id of missing) {
    const row = returned.get(id) ?? { id, recommendations: { nodes: [] } };
    cache.write(String(id), row, startedAt);
    rows.push(row);
  }
  return rows;
}

/**
 * Popular manga, the manga side's equivalent of the anime catalog: the pool manga picks are ranked from when a
 * member's manga list is too short to have community recommendations of its own. Kept on the phone
 * for a day, so it costs nothing on most visits.
 */
const MANGA_POOL_FIELDS = `media(type: MANGA, sort: POPULARITY_DESC, isAdult: false) { ${MEDIA_TASTE} }`;
const MANGA_POOL_QUERY = `query {
  p1: Page(page: 1, perPage: 50) { ${MANGA_POOL_FIELDS} }
  p2: Page(page: 2, perPage: 50) { ${MANGA_POOL_FIELDS} }
}`;
const MANGA_POOL_KEY = "manga-pool:v1";
const MANGA_POOL_FRESH_MS = 24 * 60 * 60 * 1000;

async function fetchMangaPool(): Promise<Anime[]> {
  const saved = await readDeviceCache<{ at: number; rows: Anime[] }>(MANGA_POOL_KEY).catch(() => null);
  if (saved && Array.isArray(saved.rows) && saved.rows.length && Date.now() - saved.at < MANGA_POOL_FRESH_MS) return saved.rows;
  try {
    const data = await gql<{ p1?: { media: MediaRow[] } | null; p2?: { media: MediaRow[] } | null }>(
      MANGA_POOL_QUERY,
      {},
      { auth: false, priority: "background", cacheTags: [] },
    );
    const rows = rememberMedia([...(data.p1?.media ?? []), ...(data.p2?.media ?? [])].filter((media) => !media.isAdult));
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
  const seedRows = await fetchSeedRecommendations([...likedAnime, ...likedManga].map((anime) => anime.id));
  const bySource = new Map<number, RecommendationCandidate & { title: Anime }>();
  for (const row of seedRows) {
    for (const node of row.recommendations?.nodes ?? []) {
      const media = node?.mediaRecommendation;
      if (!media || media.isAdult) continue;
      const [anime] = rememberMedia([media]);
      const candidate: RecommendationCandidate & { title: Anime } = bySource.get(anime.id) ?? { title: anime, sources: [] };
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
  if (recommendationsRevision(userId) === revision) writeRecommendationsEntry(userId, items, Date.now(), seed);
  return shuffleRecommendations(items, seed);
}

export async function applyRecommendationAction(item: HomeRecommendation, action: "watchlist" | "watched" | "remove"): Promise<QuickLogEntry | null> {
  const userId = await signedInUser();
  if (!userId) throw new Error("Sign in with AniList to save recommendations.");
  if (action === "remove") {
    await updateDismissed(userId, (ids) => [...new Set([...ids, item.anime.id])]);
    await markRecommendationsStale(userId, item.anime.id);
    return null;
  }
  const previous = getFreshQuickLogEntry(userId, item.anime.id) ?? await loadQuickLogEntry(userId, item.anime.id);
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
  const current = getFreshQuickLogEntry(userId, item.anime.id) ?? await loadQuickLogEntry(userId, item.anime.id);
  await saveQuickLogEntry(userId, item.anime.id, current, { ...current, status: previous.status, episodes: previous.episodes }, Boolean(item.anime.airing), item.anime.episodes);
}

export async function undoRecommendationRemoval(mediaId: number) {
  const userId = await signedInUser();
  if (!userId) throw new Error("Sign in with AniList to restore recommendations.");
  await updateDismissed(userId, (ids) => ids.filter((id) => id !== mediaId));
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

const PAST_SEASON_FRESH_MS = 30 * 24 * 60 * 60_000;
const CURRENT_SEASON_FRESH_MS = 2 * 60 * 60_000;
const SEASON_INDEX = ["winter", "spring", "summer", "fall"] as const;
const seasonOrdinal = (season: Anime["season"], year: number) =>
  year * 4 + Math.max(0, SEASON_INDEX.indexOf(String(season).toLowerCase() as (typeof SEASON_INDEX)[number]));
let seasonalCache: KeyedCache<Anime[]> | null = null;
function getSeasonalCache() {
  return (seasonalCache ??= createKeyedCache<Anime[]>({
    name: "seasonal-anime",
    version: 1,
    ttlMs: PAST_SEASON_FRESH_MS,
    maxEntries: 16,
    persist: true,
  }));
}
const SEASON_FIELDS = `media(season: $season, seasonYear: $year, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${MEDIA_TASTE} }`;
const SEASON_QUERY = `query ($season: MediaSeason, $year: Int) {
  p1: Page(page: 1, perPage: 50) { ${SEASON_FIELDS} }
  p2: Page(page: 2, perPage: 50) { ${SEASON_FIELDS} }
  p3: Page(page: 3, perPage: 50) { ${SEASON_FIELDS} }
}`;

/** A season's anime on AniList, most popular first (up to 150). */
export async function fetchSeasonalAnimeFor(season: Anime["season"], year: number, force = false): Promise<Anime[]> {
  const cache = getSeasonalCache();
  const cacheKey = `${season} ${year}`;
  const current = currentAnimeSeason();
  const freshMs = seasonOrdinal(season, year) < seasonOrdinal(current.season, current.year) ? PAST_SEASON_FRESH_MS : CURRENT_SEASON_FRESH_MS;
  const saved = await cache.read(cacheKey).catch(() => null);
  const now = Date.now();
  if (!force && saved && saved.at > 0 && saved.at > cache.invalidatedAt() && now - saved.at < freshMs) {
    rememberMedia(saved.value);
    return saved.value;
  }
  const fetchSeason = async () => {
    const data = await gql<Record<"p1" | "p2" | "p3", { media: MediaRow[] } | null | undefined>>(
      SEASON_QUERY,
      { season: String(season).toUpperCase(), year },
      { auth: false, cacheMs: force ? 0 : undefined, cacheTags: [] },
    );
    const rows = [...(data.p1?.media ?? []), ...(data.p2?.media ?? []), ...(data.p3?.media ?? [])];
    return rememberMedia(rows).filter((anime) => anime.cover);
  };
  try {
    if (!force) return await cache.load(cacheKey, fetchSeason);
    const startedAt = Date.now();
    const items = await fetchSeason();
    cache.write(cacheKey, items, startedAt);
    return items;
  } catch (cause) {
    if (!force && saved) {
      rememberMedia(saved.value);
      return saved.value;
    }
    throw cause;
  }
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

const AIRING_OPTIONS_QUERY = `query {
  releasing1: Page(page: 1, perPage: 50) { media(status: RELEASING, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${MEDIA_CARD} } }
  releasing2: Page(page: 2, perPage: 50) { media(status: RELEASING, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${MEDIA_CARD} } }
  upcoming: Page(page: 1, perPage: 50) { media(status: NOT_YET_RELEASED, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${MEDIA_CARD} } }
}`;

/** Every popular title airing now, the most popular announced ones, and which of them the member follows. */
export async function fetchAiringOptions(): Promise<{ shows: AiringOption[]; upcoming: UpcomingOption[]; followed: Map<number, FollowState> }> {
  const userId = await signedInUser();
  const [data, titles] = await Promise.all([
    gql<{ releasing1?: { media: MediaRow[] } | null; releasing2?: { media: MediaRow[] } | null; upcoming?: { media: MediaRow[] } | null }>(
      AIRING_OPTIONS_QUERY,
      {},
      { auth: false, cacheTags: [] },
    ),
    userId ? library(userId) : Promise.resolve([] as Anime[]),
  ]);
  const now = Date.now();
  const releasingRows = [...(data.releasing1?.media ?? []), ...(data.releasing2?.media ?? [])];
  const upcomingRows = data.upcoming?.media ?? [];
  const candidates = releasingRows.map((row) => {
    const anime = mediaToAnime(row);
    const next = row.nextAiringEpisode;
    const nextAt = next && next.airingAt * 1000 > now ? new Date(next.airingAt * 1000).toISOString() : null;
    const option: AiringOption = { id: anime.id, title: anime.title, cover: anime.cover, episodes: anime.episodes, nextEpisode: next?.episode ?? null, nextAt };
    return { option, nextAt, members: anime.popularity ?? 0 };
  });
  rememberMedia([...releasingRows, ...upcomingRows]);
  const shows = sortAiringOptions(candidates).slice(0, 60).map((item) => item.option);
  const upcoming: UpcomingOption[] = upcomingRows.map((row) => {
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
