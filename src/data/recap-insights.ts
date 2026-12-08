import { gql } from "./anilist/client";
import { MEDIA_CARD, type MediaRow } from "./anilist/media";
import { getMedia, rememberMedia } from "./anilist/media-cache";
import { getCachedQuickLogLibrary, loadQuickLogLibrary } from "./quick-log";
import type { Season, TasteInsights } from "./taste-insights";

/**
 * The recap's insights beyond counting: where a member's ratings part from everyone else's, how much of the period's
 * best anime they saw, which friends rated it most like them, and the watches worth remembering. Loaded after the
 * recap itself, so a slow read never holds the rest of it back.
 */

type Rated = TasteInsights["rated"][number];
export type CommunityScore = { score: number; raters: number };
export type RatingTake = Rated & { community: number; difference: number };
export type ScorecardTitle = { mal_id: number; title: string; cover_image: string | null; rank: number; community: number; watched: boolean };
export type Scorecard = { top: ScorecardTitle[]; watched: number; favorite: { title: string; score: number; rank: number } | null };
export type FriendTaste = { userId: string; username: string; avatarUrl: string | null; shared: number; apart: number };
export type SharedFavorite = { mal_id: number; title: string; cover_image: string | null; score: number; friends: { userId: string; username: string; avatarUrl: string | null }[] };
export type Milestone = { key: "fastest" | "longest"; value: string; title: string; detail: string; mal_id: number };
export type RecapInsights = {
  gems: RatingTake[];
  takes: RatingTake[];
  scorecard: Scorecard | null;
  closest: FriendTaste | null;
  sharedFavorites: SharedFavorite[];
};

/** A community score needs this many raters before a rating is measured against it. */
export const MIN_RATERS = 10;
/** And a rating this far from it before it counts as a hot take or a hidden gem. */
export const TAKE_GAP = 1;
/** Two rows of five on the card. */
const SCORECARD_SIZE = 10;
const SCORECARD_MIN = 5;
/** A season still airing has few ratings yet; its scorecard counts titles with this many. */
const SCORECARD_MIN_RATERS = 5;
const FRIENDS_MIN_SHARED = 3;
const LOVED = 8.5;
const FAVORITE_MIN = 7;

/** Ratings at least a point above (gems) or below (hot takes) everyone else's, biggest gap first. */
export function ratingTakes(rated: readonly Rated[], community: ReadonlyMap<number, CommunityScore>, limit = 3) {
  const measured = rated.flatMap((row) => {
    const other = community.get(row.mal_id);
    return other && other.raters >= MIN_RATERS ? [{ ...row, community: other.score, difference: row.score - other.score }] : [];
  });
  return {
    gems: measured.filter((row) => row.difference >= TAKE_GAP).sort((a, b) => b.difference - a.difference || a.mal_id - b.mal_id).slice(0, limit),
    takes: measured.filter((row) => row.difference <= -TAKE_GAP).sort((a, b) => a.difference - b.difference || a.mal_id - b.mal_id).slice(0, limit),
  };
}

/** The period's best anime by community score, which of them the member watched, and where their own favourite places. */
export function scorecard(titles: readonly { mal_id: number; title: string; cover_image: string | null }[], community: ReadonlyMap<number, CommunityScore>,
  library: ReadonlyMap<number, { status: string | null; score: number | null }>): Scorecard | null {
  const ranked = titles.flatMap((title) => {
    const other = community.get(title.mal_id);
    return other && other.raters >= SCORECARD_MIN_RATERS ? [{ ...title, community: other.score }] : [];
  }).sort((a, b) => b.community - a.community || a.mal_id - b.mal_id)
    .map((title, index) => ({ ...title, rank: index + 1, watched: isWatched(library.get(title.mal_id)?.status) }));
  if (ranked.length < SCORECARD_MIN) return null;
  const top = ranked.slice(0, SCORECARD_SIZE);
  // Only a show the member rated well is called their favourite.
  const rated = ranked.flatMap((title) => {
    const score = library.get(title.mal_id)?.score;
    return score != null && Number(score) >= FAVORITE_MIN && isWatched(library.get(title.mal_id)?.status) ? [{ title: title.title, score: Number(score), rank: title.rank }] : [];
  }).sort((a, b) => b.score - a.score || a.rank - b.rank);
  return { top, watched: top.filter((title) => title.watched).length, favorite: rated[0] ?? null };
}

const isWatched = (status: string | null | undefined) => status != null && status !== "plan";

/** The friend whose ratings sat closest to the member's on titles both rated, and the favourites they share. */
export function friendTaste(mine: readonly Rated[], theirs: readonly { user_id: string; mal_id: number; score: number }[],
  people: ReadonlyMap<string, { username: string; avatarUrl: string | null }>) {
  const myScores = new Map(mine.map((row) => [row.mal_id, row.score]));
  const byFriend = new Map<string, { shared: number; gap: number }>();
  const lovedBy = new Map<number, string[]>();
  for (const row of theirs) {
    const own = myScores.get(row.mal_id);
    if (own == null || !people.has(row.user_id)) continue;
    const entry = byFriend.get(row.user_id) ?? { shared: 0, gap: 0 };
    entry.shared++; entry.gap += Math.abs(own - row.score);
    byFriend.set(row.user_id, entry);
    if (own >= LOVED && row.score >= LOVED) lovedBy.set(row.mal_id, [...lovedBy.get(row.mal_id) ?? [], row.user_id]);
  }
  const person = (userId: string) => ({ userId, ...people.get(userId)! });
  const closest = [...byFriend].filter(([, entry]) => entry.shared >= FRIENDS_MIN_SHARED)
    .map(([userId, entry]) => ({ ...person(userId), shared: entry.shared, apart: entry.gap / entry.shared }))
    .sort((a, b) => a.apart - b.apart || b.shared - a.shared || a.username.localeCompare(b.username))[0] ?? null;
  const sharedFavorites = mine.filter((row) => lovedBy.has(row.mal_id))
    .sort((a, b) => lovedBy.get(b.mal_id)!.length - lovedBy.get(a.mal_id)!.length || b.score - a.score)
    .slice(0, 3).map((row) => ({ ...row, friends: lovedBy.get(row.mal_id)!.map(person) }));
  return { closest, sharedFavorites };
}

const DAY = 86_400_000;

/** The fastest finish (a known start, at least a few episodes) and the longest show finished in the period. */
export function milestones(finishes: TasteInsights["finishes"]): Milestone[] {
  const result: Milestone[] = [];
  const timed = finishes.filter((row) => row.start && row.episodes >= 6)
    .map((row) => ({ ...row, days: Math.round((Date.parse(`${row.finish}T00:00:00Z`) - Date.parse(`${row.start}T00:00:00Z`)) / DAY) + 1 }))
    .filter((row) => row.days >= 1)
    .sort((a, b) => b.episodes / b.days - a.episodes / a.days || a.mal_id - b.mal_id);
  const fastest = timed[0];
  if (fastest) result.push({ key: "fastest", mal_id: fastest.mal_id, title: fastest.title, value: fastest.days === 1 ? "1 day" : `${fastest.days} days`, detail: `${fastest.episodes} episodes` });
  const longest = [...finishes].filter((row) => row.episodes >= 2).sort((a, b) => b.episodes - a.episodes || a.mal_id - b.mal_id)[0];
  // The same show as the fastest finish would say the same thing twice.
  if (longest && longest.mal_id !== fastest?.mal_id) {
    result.push({ key: "longest", mal_id: longest.mal_id, title: longest.title, value: `${longest.episodes.toLocaleString()} eps`, detail: "Longest show finished" });
  }
  return result;
}

/** AniList's score for each title (0-10), with its popularity standing in for how many rated it. */
async function communityScores(ids: readonly number[]) {
  const scores = new Map<number, CommunityScore>();
  const media = await getMedia([...ids]).catch(() => new Map());
  for (const [id, anime] of media) if (anime.community > 0) scores.set(id, { score: anime.community, raters: anime.popularity ?? 0 });
  return scores;
}

/** The period's best-scored anime on AniList, for the scorecard. */
async function periodTitles(year: number, season: Season | null) {
  const data = await gql<{ Page: { media: (MediaRow | null)[] } }>(
    `query ($year: Int, $season: MediaSeason) { Page(perPage: 50) { media(type: ANIME, seasonYear: $year, season: $season, isAdult: false, popularity_greater: 2000, sort: [SCORE_DESC]) { ${MEDIA_CARD} } } }`,
    { year, season: season ? season.toUpperCase() : undefined },
  );
  return rememberMedia(data.Page.media).map((anime) => ({ mal_id: anime.id, title: anime.title, cover_image: anime.cover ?? null }));
}

async function libraryRows(userId: string, own: boolean) {
  const library = getCachedQuickLogLibrary(userId) ?? await loadQuickLogLibrary(userId, { persist: own });
  const plan = (status: string | null | undefined) => status === "planned" ? "plan" : status ?? null;
  return new Map(library.map((anime) => [anime.id, { status: plan(anime.status), score: anime.score ?? null }]));
}

/**
 * Hidden gems, hot takes and the scorecard, against AniList's community scores. Comparing with friends needs every
 * friend's list read through AniList's rate limit, so it is left out.
 */
export async function loadRecapInsights(recap: TasteInsights, userId: string, ownRecap: boolean): Promise<RecapInsights> {
  const titles = await periodTitles(recap.year, recap.season).catch(() => []);
  const [community, library] = await Promise.all([
    communityScores([...new Set([...recap.rated.map((row) => row.mal_id), ...titles.map((title) => title.mal_id)])]),
    libraryRows(userId, ownRecap),
  ]);
  return { ...ratingTakes(recap.rated, community), scorecard: scorecard(titles, community, library), closest: null, sharedFavorites: [] };
}
