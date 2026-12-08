export type MediaKind = "anime" | "manga";

/**
 * Shared title shape, for anime and manga alike (the name is historical). Every record comes from AniList:
 * `id` is the AniList media id. For manga, `episodes`/`watched` hold chapters and chapters read.
 */
export type Anime = {
  id: number;
  /** Anime unless set. */
  kind?: MediaKind;
  idMal?: number | null;
  /** Manga only. */
  volumes?: number;
  volumesRead?: number;
  /** AniList's own release status (FINISHED, RELEASING, NOT_YET_RELEASED, CANCELLED, HIATUS). */
  releaseStatus?: string | null;
  countryOfOrigin?: string | null;
  isAdult?: boolean;
  /** AniList tag names with their rank (0-100), most relevant first. */
  tags?: { name: string; rank: number; category?: string | null; spoiler?: boolean }[];
  favourites?: number;
  popularity?: number;
  /** Next episode, for airing shows. airingAt is Unix seconds. */
  nextEpisode?: { episode: number; airingAt: number } | null;
  /** The member's AniList list entry id, when the title is on their list. */
  listEntryId?: number | null;
  rewatches?: number;
  title: string;
  subtitle: string;
  episodes: number;
  watched: number;
  /** Catalog runtime for one episode/title, when available. */
  runtimeMinutes?: number;
  score: number | null;
  community: number;
  color: string;
  motif: string;
  description: string;
  season: "Winter" | "Spring" | "Summer" | "Fall";
  year?: number;
  members?: number;
  studios?: string[];
  /** Catalog format such as TV, Movie, or Special. */
  type?: string;
  /** Whether the title is a sequel or prequel, as tagged by the catalog. */
  canStartHere?: string | null;
  cover?: string;
  banner?: string;
  airing?: boolean;
  /** Has not started airing yet: it can be planned but not rated or logged. */
  unreleased?: boolean;
  favorite?: boolean;
  following?: boolean;
  genres: string[];
  /** null when the member never picked a status (for example, a rating only). */
  status: "watching" | "completed" | "on_hold" | "dropped" | "planned" | null;
};

export function matchesAnimeFormat(type: string | null | undefined, format: string) {
  if (format === "All") return true;
  const normalized = type?.trim().toLowerCase();
  if (!normalized) return format === "Shows";
  if (format === "Shows") return normalized === "show" || normalized === "tv" || (normalized.startsWith("tv ") && !normalized.includes("special"));
  if (format === "Movies") return normalized === "movie" || normalized === "film";
  return normalized.includes("special") || normalized === "ova" || normalized === "ona" || normalized === "music";
}
