import { loadAnimeDetail, peekAnimeDetail } from "./title-page-cache";

export type FranchiseEntry = { id: number; title: string; label: string; cover: string | null; year: number | null; episodes: number };

/** The titles AniList relates to this one that belong to the same story (not shared-character crossovers). */
const STORY_RELATIONS = new Set(["PREQUEL", "SEQUEL", "PARENT", "SIDE_STORY", "SPIN_OFF", "ALTERNATIVE", "SUMMARY", "SOURCE", "ADAPTATION", "COMPILATION", "CONTAINS"]);

function entriesFor(id: number, detail: NonNullable<ReturnType<typeof peekAnimeDetail>>): FranchiseEntry[] {
  const related = detail.related.filter((entry) => STORY_RELATIONS.has(entry.relation));
  if (!related.length) return [];
  const current: FranchiseEntry = { id, title: detail.anime.title, label: "This title", cover: detail.anime.cover ?? null, year: detail.anime.year ?? null, episodes: detail.anime.episodes };
  const others = related.map(({ anime, label }) => ({ id: anime.id, title: anime.title, label, cover: anime.cover ?? null, year: anime.year ?? null, episodes: anime.episodes }));
  // Prequels and parents first, then this title, then everything after it.
  const before = others.filter((_, index) => related[index].relation === "PREQUEL" || related[index].relation === "PARENT");
  const after = others.filter((_, index) => related[index].relation !== "PREQUEL" && related[index].relation !== "PARENT");
  return [...before, current, ...after];
}

export function peekFranchise(id: number): FranchiseEntry[] | null {
  const detail = peekAnimeDetail(id);
  return detail ? entriesFor(id, detail) : null;
}

/** This title with its prequels, sequels, side stories and adaptations, from the title page's AniList data. */
export async function fetchFranchise(id: number): Promise<FranchiseEntry[]> {
  const detail = await loadAnimeDetail(id);
  return detail ? entriesFor(id, detail) : [];
}
