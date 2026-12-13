import type { Anime, MediaKind } from "./anime";
import { kindOf, wordsFor } from "./media-words";

export const PROFILE_LIBRARY_FILTERS = [
  { key: "all", label: "All" },
  { key: "watching", label: "Watching" },
  { key: "completed", label: "Completed" },
  { key: "planned", label: "Plan to watch" },
  { key: "on_hold", label: "On hold" },
  { key: "dropped", label: "Dropped" },
  { key: "unassigned", label: "No status" },
  // Not a watch status: the titles they hearted, whatever their status.
  { key: "liked", label: "Liked" },
] as const;
export type ProfileLibraryFilter = typeof PROFILE_LIBRARY_FILTERS[number]["key"];
export const PROFILE_LIBRARY_SORTS = ["Recently updated", "Title", "Rating"] as const;
export type ProfileLibrarySort = typeof PROFILE_LIBRARY_SORTS[number];
export type ProfileLibrarySectionKey = Exclude<ProfileLibraryFilter, "all" | "liked">;
export type ProfileLibrarySection = { key: ProfileLibrarySectionKey; label: string; items: Anime[] };

/** A filter's name for anime or manga: manga is Reading and Plan to read. */
export function profileFilterLabel(key: ProfileLibraryFilter, kind: MediaKind = "anime"): string {
  if (kind === "manga" && key === "watching") return "Reading";
  if (kind === "manga" && key === "planned") return "Plan to read";
  return PROFILE_LIBRARY_FILTERS.find((item) => item.key === key)!.label;
}

/** Match the main Library's watch-status order, without its owner-only unrated queue. */
export function groupProfileLibrarySections(items: readonly Anime[], kind: MediaKind = "anime"): ProfileLibrarySection[] {
  const groups = new Map<ProfileLibrarySectionKey, Anime[]>();
  for (const anime of items) {
    const key = anime.status ?? "unassigned";
    const group = groups.get(key) ?? [];
    group.push(anime); groups.set(key, group);
  }
  const order: readonly ProfileLibrarySectionKey[] = ["watching", "planned", "completed", "on_hold", "dropped", "unassigned"];
  return order.flatMap((key) => {
    const rows = groups.get(key);
    return rows?.length ? [{ key, label: key === "unassigned" ? kind === "manga" ? "No reading status" : "No watch status" : profileFilterLabel(key, kind), items: rows }] : [];
  });
}

export function profileLibraryCounts(library: readonly Anime[]): Record<ProfileLibraryFilter, number> {
  const counts = { all: library.length, watching: 0, completed: 0, planned: 0, on_hold: 0, dropped: 0, unassigned: 0, liked: 0 };
  for (const anime of library) { counts[anime.status ?? "unassigned"]++; if (anime.favorite) counts.liked++; }
  return counts;
}

export function filterProfileLibrary(library: readonly Anime[], filter: ProfileLibraryFilter, query: string, sort: ProfileLibrarySort): Anime[] {
  const term = query.trim().toLowerCase();
  const items = library.filter((anime) => (filter === "all" || (filter === "liked" ? Boolean(anime.favorite) : (anime.status ?? "unassigned") === filter)) && anime.title.toLowerCase().includes(term));
  if (sort === "Title") items.sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id);
  if (sort === "Rating") items.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.title.localeCompare(b.title) || a.id - b.id);
  return items;
}

export function profileLibraryProgress(anime: Anime, t: (key: string) => string = key => key): string | null {
  if (anime.status !== "watching" && anime.status !== "dropped" && anime.status !== "on_hold") return null;
  const watched = Number.isFinite(anime.watched) ? Math.max(0, Math.floor(anime.watched)) : 0;
  const unit = t(wordsFor(kindOf(anime)).short);
  return Number.isFinite(anime.episodes) && anime.episodes > 0 ? `${watched}/${Math.floor(anime.episodes)} ${unit}` : `${watched} ${unit}`;
}

export function profileLibraryStatus(status: Anime["status"], kind: MediaKind = "anime"): string {
  return profileFilterLabel(status ?? "unassigned", kind);
}
