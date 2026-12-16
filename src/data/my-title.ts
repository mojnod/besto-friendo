import type { Anime, MediaKind } from "./anime";
import type { QuickLogEntry, QuickLogStatus } from "./quick-log";

// What the signed-in member has done with a title (watch status, rating), as posters and the title page show it.
// No imports at run time, so it runs under node --test.

export type MyTitle = { status: Anime["status"]; score: number | null; kind?: MediaKind };

const LIBRARY_STATUS: Record<NonNullable<Anime["status"]>, string> = {
  watching: "Watching", completed: "Completed", on_hold: "On hold", dropped: "Dropped", planned: "Planned",
};
const QUICK_LOG_STATUS: Record<NonNullable<QuickLogStatus>, string> = {
  watching: "Watching", completed: "Completed", paused: "On hold", dropped: "Dropped", plan: "Planned",
};

// The website's colours for these statuses on its poster cards (components/seasonal/seasonal-card.tsx, default theme),
// so a status looks the same on both. They sit on poster art, not the theme, so they are fixed. The words are the app's
// own (Completed, On hold), as its Quick Log says them; the website says Finished and Paused.
const STATUS_COLORS: Record<NonNullable<Anime["status"]>, string> = {
  planned: "#59D7A1", watching: "#7DB3FF", on_hold: "#63C7CE", completed: "#FFCA4B", dropped: "#88857B",
};

/** The word a poster shows for a library status: manga is Reading, not Watching. Null for none. */
export function statusTag(status: Anime["status"], kind: MediaKind = "anime", t: (key: string) => string = key => key): string | null {
  if (!status) return null;
  return kind === "manga" && status === "watching" ? "Reading" : LIBRARY_STATUS[status];
}

/** The colour a poster draws that word in. */
export function statusTagColor(status: Anime["status"]): string | null {
  return status ? STATUS_COLORS[status] : null;
}

/** A rating as the rating chart writes it: 8.75, 8.5, 8. */
export function formatMyScore(score: number): string {
  return String(Number(score.toFixed(2)));
}

// One index per library array: posters look titles up by id as they render, and a new library array makes a new index.
const indexes = new WeakMap<readonly Anime[], ReadonlyMap<number, MyTitle>>();

/** The member's status and rating for every title they have either for, by title id. */
export function myTitles(library: readonly Anime[]): ReadonlyMap<number, MyTitle> {
  let index = indexes.get(library);
  if (!index) {
    const built = new Map<number, MyTitle>();
    for (const anime of library) if (anime.status || anime.score != null) built.set(anime.id, { status: anime.status, score: anime.score, kind: anime.kind ?? "anime" });
    index = built;
    indexes.set(library, index);
  }
  return index;
}

/**
 * The title page's log button once the member has logged the title, the way Letterboxd says "You've logged this film":
 * "Watching · Ep 4 of 12 · You rated 8.5 · Liked" (manga: "Reading · Ch 4 of 12"). Null when there is nothing logged, so the button keeps its invitation.
 */
export function myLogSummary(entry: QuickLogEntry | null, totalEpisodes = 0, kind: MediaKind = "anime", t: (key: string) => string = key => key, formatScore: (score: number) => string = formatMyScore): string | null {
  if (!entry) return null;
  const parts: string[] = [];
  if (entry.status) {
    const progress = entry.status !== "completed" && entry.status !== "plan" && entry.episodes > 0
      ? ` · ${t(kind === "manga" ? "Ch" : "Ep")} ${totalEpisodes > 0 ? t("{n} of {total}").replace("{n}", String(entry.episodes)).replace("{total}", String(totalEpisodes)) : entry.episodes}` : "";
    parts.push(t(kind === "manga" && entry.status === "watching" ? "Reading" : QUICK_LOG_STATUS[entry.status]) + progress);
  }
  if (entry.score != null) parts.push(t("You rated {n}").replace("{n}", formatScore(entry.score)));
  if (entry.favorite) parts.push(t("Liked"));
  return parts.length ? parts.join(" · ") : null;
}
