import type { Anime, MediaKind } from "./anime";

/** Anime is watched in episodes; manga is read in chapters. Every list, tracker and stat says it the right way round. */
export const MEDIA_WORDS = {
  anime: { noun: "anime", watching: "Watching", planned: "Plan to Watch", done: "Watched", unit: "episode", units: "episodes", Unit: "Episode", Units: "Episodes", short: "eps", verb: "watch", time: "Days watched" },
  manga: { noun: "manga", watching: "Reading", planned: "Plan to Read", done: "Read", unit: "chapter", units: "chapters", Unit: "Chapter", Units: "Chapters", short: "ch", verb: "read", time: "Volumes read" },
} as const satisfies Record<MediaKind, Record<string, string>>;

export const kindOf = (anime: Pick<Anime, "kind">): MediaKind => anime.kind ?? "anime";
export const wordsFor = (kind: MediaKind) => MEDIA_WORDS[kind];
