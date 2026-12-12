import { youtubeThumbnail } from "./youtube";
import { type Anime, type MediaKind } from "./anime";
import type { AnimeReview } from "./anime-community";
import { gql } from "./anilist/client";
import { formatLabel, fuzzyToIso, MEDIA_CARD, MEDIA_TASTE, mediaToAnime, type MediaRow } from "./anilist/media";
import { rememberDetailedMedia, rememberMedia } from "./anilist/media-cache";
import { CREDITS_FIELDS, mapCredits, type TitleCredits } from "./anilist/people";

/**
 * A title page's facts, all from one AniList request: the media with its description, score distribution, streaming
 * links, related titles and the community's recommendations. One request per title keeps the page inside AniList's
 * rate limit (30 a minute) even when someone opens several titles in a row.
 */
const previewCache = new Map<number, Anime>();

export function cacheAnimePreview(anime: Anime) { previewCache.set(anime.id, anime); }
export function getCachedAnimePreview(id: number) { return previewCache.get(id) ?? null; }

export type RatingBucket = { score: number; count: number };
export type StreamingProvider = { name: string; url: string; color: string | null; icon: string | null };
export type RelatedTitle = { relation: string; label: string; anime: Anime };

export type AnimeDetailData = {
  anime: Anime;
  synopsis: string | null;
  studio: string | null;
  type: string | null;
  source: string | null;
  duration: string | null;
  startDate: string | null;
  /** How many AniList members scored it. */
  ratings: number | null;
  /** AniList's score out of 10, when enough members scored it. */
  communityScore: number | null;
  histogram: RatingBucket[];
  providers: StreamingProvider[];
  related: RelatedTitle[];
  recommendations: Anime[];
  siteUrl: string | null;
  trailer: Trailer | null;
  /** AniList's rankings, e.g. "#1 Most Popular All Time", "#6 Highest Rated 2018". */
  rankings: Ranking[];
  /** How many members have it as Current, Completed, Planning, Paused and Dropped, in that order. */
  statusCounts: StatusCount[];
  /** AniList's recent activity per day, oldest first. */
  activity: { at: number; count: number }[];
  favourites: number | null;
  /** Main cast with Japanese voice actors, key staff and studios. */
  credits: TitleCredits;
  /** Initial page of popular reviews loaded alongside the title detail. */
  initialReviews?: AnimeReview[];
};

export type Trailer = { site: string; id: string; url: string | null; thumbnail: string | null };
export type Ranking = { rank: number; type: "RATED" | "POPULAR"; label: string };
export type StatusCount = { status: "CURRENT" | "COMPLETED" | "PLANNING" | "PAUSED" | "DROPPED"; count: number };
const STATUS_ORDER: StatusCount["status"][] = ["CURRENT", "COMPLETED", "PLANNING", "PAUSED", "DROPPED"];

const DETAIL_QUERY = `query ($id: Int) {
  Media(id: $id) {
    ${MEDIA_TASTE}
    description(asHtml: false)
    source
    siteUrl
    trailer { id site thumbnail }
    favourites
    rankings { rank type allTime season year context }
    stats { scoreDistribution { score amount } statusDistribution { status amount } }
    trends(sort: DATE_DESC, perPage: 30) { nodes { date trending } }
    ${CREDITS_FIELDS}
    externalLinks { site url type color icon isDisabled }
    relations { edges { relationType(version: 2) node { ${MEDIA_CARD} } } }
    recommendations(sort: RATING_DESC, perPage: 12) { nodes { rating mediaRecommendation { ${MEDIA_CARD} } } }
    reviews(sort: [RATING_DESC, CREATED_AT_DESC], page: 1, perPage: 25) { nodes { id summary body(asHtml: false) rating ratingAmount userRating score createdAt user { id name avatar { medium } } } }
  }
}`;

type DetailReviewNode = {
  id: number;
  summary?: string | null;
  body?: string | null;
  rating?: number | null;
  ratingAmount?: number | null;
  userRating?: "NO_VOTE" | "UP_VOTE" | "DOWN_VOTE" | null;
  score?: number | null;
  createdAt: number;
  user?: { id: number; name?: string | null; avatar?: { medium?: string | null } | null } | null;
};

type DetailRow = MediaRow & Parameters<typeof mapCredits>[0] & {
  source?: string | null;
  siteUrl?: string | null;
  trailer?: { id?: string | null; site?: string | null; thumbnail?: string | null } | null;
  favourites?: number | null;
  rankings?: ({ rank: number; type: string; allTime: boolean | null; season: string | null; year: number | null; context: string } | null)[] | null;
  stats?: { scoreDistribution?: ({ score: number; amount: number } | null)[] | null; statusDistribution?: ({ status: string | null; amount: number } | null)[] | null } | null;
  trends?: { nodes?: ({ date: number; trending: number | null } | null)[] | null } | null;
  externalLinks?: ({ site: string; url: string | null; type: string | null; color: string | null; icon: string | null; isDisabled: boolean | null } | null)[] | null;
  relations?: { edges?: ({ relationType: string | null; node: MediaRow | null } | null)[] | null } | null;
  recommendations?: { nodes?: ({ rating: number | null; mediaRecommendation: MediaRow | null } | null)[] | null } | null;
  reviews?: { nodes?: (DetailReviewNode | null)[] | null } | null;
};

const RELATION_LABELS: Record<string, string> = {
  PREQUEL: "Prequel", SEQUEL: "Sequel", PARENT: "Parent Story", SIDE_STORY: "Side Story", SPIN_OFF: "Spin-off",
  ALTERNATIVE: "Alternative", SUMMARY: "Summary", ADAPTATION: "Adaptation", SOURCE: "Source", COMPILATION: "Compilation",
  CONTAINS: "Contains", CHARACTER: "Shared Characters", OTHER: "Other",
};
// The order a franchise reads in: what comes before, the main line, then everything around it.
const RELATION_ORDER = ["PREQUEL", "PARENT", "SEQUEL", "SIDE_STORY", "SPIN_OFF", "ALTERNATIVE", "SOURCE", "ADAPTATION", "SUMMARY", "COMPILATION", "CONTAINS", "OTHER", "CHARACTER"];

const SOURCE_LABELS: Record<string, string> = {
  ORIGINAL: "Original", MANGA: "Manga", LIGHT_NOVEL: "Light Novel", VISUAL_NOVEL: "Visual Novel", VIDEO_GAME: "Video Game",
  OTHER: "Other", NOVEL: "Novel", DOUJINSHI: "Doujinshi", ANIME: "Anime", WEB_NOVEL: "Web Novel", LIVE_ACTION: "Live Action",
  GAME: "Game", COMIC: "Comic", MULTIMEDIA_PROJECT: "Multimedia Project", PICTURE_BOOK: "Picture Book",
};

/** AniList descriptions carry a little HTML (<br>, <i>) and source notes; the page shows plain text. */
export function plainDescription(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, "\"").replace(/&#039;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** AniList's score distribution (10, 20 … 100) as ten buckets on the app's 1–10 scale. */
export function histogramFrom(rows: DetailRow["stats"]): RatingBucket[] {
  const buckets = Array.from({ length: 10 }, (_, index) => ({ score: index + 1, count: 0 }));
  for (const row of rows?.scoreDistribution ?? []) {
    if (!row) continue;
    const index = Math.round(row.score / 10) - 1;
    if (index >= 0 && index < 10 && row.amount > 0) buckets[index].count += row.amount;
  }
  return buckets;
}

const titleCase = (value: string) => value.replace(/\b\w/g, (letter) => letter.toUpperCase());

/** A trailer AniList lists, with a link that opens it (YouTube or Dailymotion). */
export function trailerFrom(row: DetailRow["trailer"]): Trailer | null {
  if (!row?.id || !row.site) return null;
  const site = row.site.toLowerCase();
  const id = row.id;
  const url = site === "youtube" ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
    : site === "dailymotion" ? `https://www.dailymotion.com/video/${encodeURIComponent(id)}` : null;
  const thumbnail = row.thumbnail && /^https:\/\//i.test(row.thumbnail) ? row.thumbnail
    : site === "youtube" ? youtubeThumbnail(id) : null;
  return { site, id, url, thumbnail };
}

/** AniList's rankings as it labels them: "#101 Highest Rated All Time", "#1 Most Popular 2018", "#3 Most Popular Fall 2018". */
export function rankingsFrom(rows: DetailRow["rankings"]): Ranking[] {
  return (rows ?? []).flatMap((row) => {
    if (!row || !(row.rank > 0) || (row.type !== "RATED" && row.type !== "POPULAR")) return [];
    const base = titleCase(row.context.replace(/\s*all time\s*$/i, "").trim());
    const when = row.allTime ? "All Time" : [row.season ? titleCase(row.season.toLowerCase()) : null, row.year].filter(Boolean).join(" ");
    return [{ rank: row.rank, type: row.type, label: `#${row.rank} ${base}${when ? ` ${when}` : ""}` }];
  });
}

export function statusCountsFrom(rows: DetailRow["stats"]): StatusCount[] {
  const counts = new Map<string, number>();
  for (const row of rows?.statusDistribution ?? []) if (row?.status && row.amount > 0) counts.set(row.status, (counts.get(row.status) ?? 0) + row.amount);
  return STATUS_ORDER.filter((status) => counts.has(status)).map((status) => ({ status, count: counts.get(status)! }));
}

export function activityFrom(rows: DetailRow["trends"]): { at: number; count: number }[] {
  return (rows?.nodes ?? []).flatMap((node) => node && Number.isFinite(node.date) && node.trending != null ? [{ at: node.date * 1000, count: node.trending }] : [])
    .sort((a, b) => a.at - b.at);
}

function durationLabel(kind: MediaKind, minutes: number | null | undefined): string | null {
  if (kind === "manga" || !minutes) return null;
  return minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60 ? `${minutes % 60} min` : ""}`.trim() : `${minutes} min per ep`;
}

export function mapAnimeDetail(row: DetailRow): AnimeDetailData {
  const anime = mediaToAnime(row);
  const synopsis = plainDescription(row.description);
  anime.description = synopsis || anime.description;
  const histogram = histogramFrom(row.stats);
  const ratings = histogram.reduce((sum, bucket) => sum + bucket.count, 0);
  const providers = (row.externalLinks ?? []).flatMap((link) => link && link.type === "STREAMING" && !link.isDisabled && link.url && /^https:\/\//i.test(link.url)
    ? [{ name: link.site, url: link.url, color: link.color, icon: link.icon }] : []);
  const seen = new Set<string>();
  const uniqueProviders = providers.filter((provider) => !seen.has(provider.name) && seen.add(provider.name));
  const related = (row.relations?.edges ?? [])
    .flatMap((edge) => edge?.node && edge.relationType ? [{ relation: edge.relationType, label: RELATION_LABELS[edge.relationType] ?? formatLabel(edge.relationType) ?? edge.relationType, anime: mediaToAnime(edge.node) }] : [])
    .filter((entry) => !entry.anime.isAdult)
    .sort((a, b) => RELATION_ORDER.indexOf(a.relation) - RELATION_ORDER.indexOf(b.relation) || (a.anime.year ?? 9999) - (b.anime.year ?? 9999));
  const recommendations = (row.recommendations?.nodes ?? [])
    .flatMap((node) => node?.mediaRecommendation && (node.rating ?? 0) > 0 ? [mediaToAnime(node.mediaRecommendation)] : [])
    .filter((title) => !title.isAdult);
  const initialReviews = row.reviews ? (row.reviews.nodes ?? []).flatMap((node): AnimeReview[] => node ? [{
    id: String(node.id),
    animeId: row.id,
    userId: node.user?.id != null ? String(node.user.id) : "",
    username: node.user?.name ?? "AniList member",
    avatarUrl: node.user?.avatar?.medium ?? null,
    summary: node.summary ?? "",
    content: node.body ?? "",
    createdAt: new Date(node.createdAt * 1000).toISOString(),
    score: node.score ? node.score / 10 : null,
    likeCount: node.rating ?? 0,
    ratingAmount: node.ratingAmount ?? 0,
    likedByMe: node.userRating === "UP_VOTE",
    dislikedByMe: node.userRating === "DOWN_VOTE",
    private: false,
    siteUrl: null,
    spoilerFree: false,
  }] : []) : undefined;
  const score = row.meanScore ?? null;
  return {
    anime,
    synopsis: synopsis || null,
    studio: anime.studios?.[0] ?? null,
    type: formatLabel(row.format) ?? null,
    source: row.source ? SOURCE_LABELS[row.source] ?? row.source : null,
    duration: durationLabel(anime.kind ?? "anime", row.duration),
    startDate: fuzzyToIso(row.startDate ?? null),
    ratings: ratings || null,
    communityScore: score != null && ratings >= 20 ? score / 10 : null,
    histogram,
    providers: uniqueProviders.slice(0, 12),
    related,
    recommendations,
    siteUrl: row.siteUrl ?? null,
    trailer: trailerFrom(row.trailer),
    rankings: rankingsFrom(row.rankings),
    statusCounts: statusCountsFrom(row.stats),
    activity: activityFrom(row.trends),
    favourites: row.favourites ?? null,
    credits: mapCredits(row),
    ...(initialReviews ? { initialReviews } : {}),
  };
}

/** The title's page data, or null when AniList has no such title. */
export async function fetchAnimeDetail(id: number, onMetadata?: (detail: AnimeDetailData) => void): Promise<AnimeDetailData | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const data = await gql<{ Media: DetailRow | null }>(DETAIL_QUERY, { id }, { cacheTags: ["media-stats"] }).catch((cause) => {
    if ((cause as { status?: number }).status === 404) return { Media: null };
    throw cause;
  });
  if (!data.Media) return null;
  const recommendations = data.Media.recommendations?.nodes ?? [];
  rememberMedia([data.Media, ...(data.Media.relations?.edges ?? []).flatMap((edge) => edge?.node ? [edge.node] : []), ...recommendations.flatMap((node) => node?.mediaRecommendation ? [node.mediaRecommendation] : [])]);
  rememberDetailedMedia(id, recommendations.flatMap((node): [number, number][] => node?.mediaRecommendation && node.rating && node.rating > 0 ? [[node.mediaRecommendation.id, node.rating]] : []));
  const detail = mapAnimeDetail(data.Media);
  cacheAnimePreview(detail.anime);
  onMetadata?.(detail);
  return detail;
}
