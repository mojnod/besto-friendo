import type { Anime, MediaKind } from "./anime";
import { wordsFor } from "./media-words";
import { DEFAULT_LIBRARY_COLUMNS, MIN_LIBRARY_COLUMNS } from "./library-layout";
export type LibraryRow = { key: string; anime: Anime[]; tracker: boolean };
export type LibrarySection = { title: string; count: number; data: LibraryRow[]; quickRateIds?: number[] };

function releasedEpisodeAt(value: string | null | undefined, now: number): number {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) && time <= now ? time : Number.MIN_SAFE_INTEGER;
}
/** Stable section/order rules are independent of how many rows a virtualized list mounts. */
export function groupLibrarySections(items: Anime[], confirming: ReadonlySet<number> = new Set(), columns = DEFAULT_LIBRARY_COLUMNS, releaseDate?: (id: number) => string | null | undefined, kind: MediaKind = "anime", showUnrated = true, hideUnreleasedPlanned = false): LibrarySection[] {
  const words = wordsFor(kind);
  const statuses = ["watching", "planned", "completed", "on_hold", "dropped", null] as const;
  const groups: Anime[][] = Array.from({ length: statuses.length + 1 }, () => []);
  for (const anime of items) {
    if (hideUnreleasedPlanned && anime.status === "planned" && anime.unreleased) continue;
    const statusIndex = statuses.indexOf(anime.status);
    const tracking = confirming.has(anime.id) || (anime.status === "watching" && (!anime.episodes || anime.watched < anime.episodes));
    // Old Watched toggles left episode progress behind after clearing the status.
    // Paused and dropped titles stay in On hold / Dropped, including those without a rating.
    const needsRating = showUnrated && anime.score == null && (anime.status === "completed" ||
      (anime.watched > 0 && anime.status === "watching"));
    const index = tracking ? 0 : needsRating ? 1 : statusIndex > 0 ? statusIndex + 1 : statusIndex;
    groups[index < 0 ? groups.length - 1 : index].push(anime);
  }
  // The saved density is a phone preference. An unfolded row can fit more than five.
  const posterColumns = Number.isFinite(columns) ? Math.max(MIN_LIBRARY_COLUMNS, Math.round(columns)) : DEFAULT_LIBRARY_COLUMNS;
  if (releaseDate && groups[0].length > 1) {
    const now = Date.now();
    groups[0] = groups[0].map((anime) => ({ anime, at: releasedEpisodeAt(releaseDate(anime.id), now) }))
      .sort((left, right) => right.at - left.at).map(({ anime }) => anime);
  }
  return [words.watching, `${words.done} · not rated`, words.planned, "Completed", "On hold", "Dropped", kind === "manga" ? "No reading status" : "No watch status"].map((title, index) => {
    const rows = groups[index];
    const data: LibraryRow[] = [];
    const size = index === 0 ? 1 : posterColumns;
    for (let offset = 0; offset < rows.length; offset += size) {
      const anime = rows.slice(offset, offset + size);
      data.push({ key: `${title}:${anime.map((item) => item.id).join(":")}`, anime, tracker: index === 0 });
    }
    return { title, count: rows.length, data, quickRateIds: index === 1 ? rows.map((anime) => anime.id) : undefined };
  }).filter((section) => section.count > 0);
}
