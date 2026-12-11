import { type Anime, type MediaKind } from "../anime";

/**
 * AniList media in the app's shape. One fragment is used everywhere a poster appears, so a title fetched for one
 * screen can be shown on any other from the shared cache.
 */
export const MEDIA_CARD = `
  id idMal type format status episodes chapters volumes duration season seasonYear countryOfOrigin isAdult
  title { romaji english native userPreferred }
  coverImage { extraLarge large color }
  bannerImage
  genres
  meanScore weightedScore popularity favourites
  startDate { year month day }
  studios(isMain: true) { nodes { name } }
  nextAiringEpisode { episode airingAt }
`;

/** The card plus what taste maths (Besto Type, predictions, recommendations) needs. */
export const MEDIA_TASTE = `${MEDIA_CARD}
  tags { name rank category isGeneralSpoiler isMediaSpoiler }
`;

export type FuzzyDate = { year: number | null; month: number | null; day: number | null } | null;

export type MediaRow = {
  id: number;
  idMal?: number | null;
  type?: "ANIME" | "MANGA" | null;
  format?: string | null;
  status?: string | null;
  episodes?: number | null;
  chapters?: number | null;
  volumes?: number | null;
  duration?: number | null;
  season?: string | null;
  seasonYear?: number | null;
  countryOfOrigin?: string | null;
  isAdult?: boolean | null;
  title?: { romaji?: string | null; english?: string | null; native?: string | null; userPreferred?: string | null } | null;
  coverImage?: { extraLarge?: string | null; large?: string | null; color?: string | null } | null;
  bannerImage?: string | null;
  genres?: (string | null)[] | null;
  meanScore?: number | null;
  weightedScore?: number | null;
  popularity?: number | null;
  favourites?: number | null;
  startDate?: FuzzyDate;
  studios?: { nodes?: ({ name: string } | null)[] | null } | null;
  nextAiringEpisode?: { episode: number; airingAt: number } | null;
  tags?: ({ name: string; rank?: number | null; category?: string | null; isGeneralSpoiler?: boolean | null; isMediaSpoiler?: boolean | null } | null)[] | null;
  description?: string | null;
};

export type TitlePreference = "english" | "romaji" | "native";
let titlePreference: TitlePreference = "english";
/** Maps an AniList UserOptions.titleLanguage enum value to the app's title preference. */
export function titlePreferenceFromAniList(language: string | null | undefined): TitlePreference {
  const normalized = language?.toUpperCase();
  if (normalized?.startsWith("NATIVE")) return "native";
  if (normalized?.startsWith("ROMAJI")) return "romaji";
  return "english";
}
export function getTitlePreference(): TitlePreference { return titlePreference; }
/** Follows the member's AniList title language (set from the session). */
export function setTitlePreference(preference: TitlePreference) { titlePreference = preference; }

export function preferredTitle(title: MediaRow["title"], preference = titlePreference): string {
  if (!title) return "Untitled";
  const order = preference === "romaji" ? [title.romaji, title.english, title.native]
    : preference === "native" ? [title.native, title.romaji, title.english]
      : [title.english, title.romaji, title.native];
  return order.find((value) => value?.trim())?.trim() ?? title.userPreferred ?? "Untitled";
}

const FORMAT_LABELS: Record<string, string> = {
  TV: "TV", TV_SHORT: "TV Short", MOVIE: "Movie", SPECIAL: "Special", OVA: "OVA", ONA: "ONA", MUSIC: "Music",
  MANGA: "Manga", NOVEL: "Light Novel", ONE_SHOT: "One Shot",
};
export const formatLabel = (format: string | null | undefined) => format ? FORMAT_LABELS[format] ?? format : undefined;

function seasonOf(row: MediaRow): Anime["season"] {
  const value = row.season?.toUpperCase();
  if (value === "WINTER") return "Winter";
  if (value === "SUMMER") return "Summer";
  if (value === "FALL") return "Fall";
  if (value === "SPRING") return "Spring";
  // Manga (and undated anime) have no season: place them by start month.
  const month = row.startDate?.month ?? 4;
  return month <= 3 ? "Winter" : month <= 6 ? "Spring" : month <= 9 ? "Summer" : "Fall";
}

export function kindOf(row: Pick<MediaRow, "type">): MediaKind {
  return row.type === "MANGA" ? "manga" : "anime";
}

/** A title from AniList as the app's Anime, with no list data (status null, unscored). */
export function mediaToAnime(row: MediaRow): Anime {
  const kind = kindOf(row);
  const title = preferredTitle(row.title);
  const year = row.seasonYear ?? row.startDate?.year ?? undefined;
  const studios = (row.studios?.nodes ?? []).flatMap((node) => node?.name ? [node.name] : []);
  const genres = (row.genres ?? []).filter((genre): genre is string => Boolean(genre));
  const score = row.weightedScore ?? row.meanScore ?? 0;
  const length = kind === "manga" ? row.chapters ?? 0 : row.episodes ?? 0;
  return {
    id: row.id,
    kind,
    idMal: row.idMal ?? null,
    title,
    subtitle: [studios[0], year].filter(Boolean).join(" · ") || formatLabel(row.format) || (kind === "manga" ? "Manga" : "Anime"),
    episodes: Math.max(0, length),
    watched: 0,
    volumes: row.volumes ?? undefined,
    runtimeMinutes: row.duration ?? undefined,
    score: null,
    community: score / 10,
    color: row.coverImage?.color ?? "#4B5D73",
    motif: title.slice(0, 1).toUpperCase(),
    description: genres.slice(0, 3).join(" · ") || formatLabel(row.format) || "",
    season: seasonOf(row),
    year,
    members: row.popularity ?? undefined,
    popularity: row.popularity ?? undefined,
    favourites: row.favourites ?? undefined,
    studios,
    type: formatLabel(row.format),
    canStartHere: null,
    cover: row.coverImage?.extraLarge ?? row.coverImage?.large ?? undefined,
    banner: row.bannerImage ?? undefined,
    airing: row.status === "RELEASING",
    unreleased: row.status === "NOT_YET_RELEASED",
    releaseStatus: row.status ?? null,
    countryOfOrigin: row.countryOfOrigin ?? null,
    isAdult: Boolean(row.isAdult),
    nextEpisode: row.nextAiringEpisode ?? null,
    tags: row.tags ? row.tags.flatMap((tag) => tag ? [{ name: tag.name, rank: tag.rank ?? 0, category: tag.category ?? null, spoiler: Boolean(tag.isGeneralSpoiler || tag.isMediaSpoiler) }] : []) : undefined,
    genres,
    status: null,
  };
}

/** AniList's fuzzy date as an ISO day, or null when the year is missing. */
export function fuzzyToIso(date: FuzzyDate): string | null {
  if (!date?.year) return null;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.year}-${pad(date.month ?? 1)}-${pad(date.day ?? 1)}`;
}

export function isoToFuzzy(iso: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function anilistUrl(kind: MediaKind, id: number) {
  return `https://anilist.co/${kind}/${id}`;
}
