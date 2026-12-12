import type { Anime, MediaKind } from "./anime";

export function discussionRoute(id: number, position: number, kind: MediaKind = "anime") {
  return { pathname: "/episode-chat" as const, params: { animeId: String(id), episode: String(position), kind } };
}

/** Manga in progress may have no final chapter count. Start at the reader's progress or chapter one. */
export function discussionStart(item: Anime, progress: number) {
  if (item.unreleased) return 0;
  if (item.kind === "manga") return Math.min(progress || 1, item.episodes || Infinity);
  const latest = item.nextEpisode ? Math.max(0, item.nextEpisode.episode - 1) : item.episodes;
  return Math.min(latest, Math.max(1, progress || latest));
}
