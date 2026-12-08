import type { Anime } from "./anime";

export type SearchCatalogIndex = { rows: Anime[]; popular: Anime[]; text: Map<number, string> };
/** Normalize and order once per catalog update, rather than for every typed character. */
// One index per catalog array: the Search tab and Library's add page are separate screens, and each built it again
// (sorting and lower-casing every title) every time it opened.
const indexes = new WeakMap<Anime[], SearchCatalogIndex>();

export function indexSearchCatalog(rows: Anime[]): SearchCatalogIndex {
  let index = indexes.get(rows);
  if (!index) { index = buildSearchIndex(rows); indexes.set(rows, index); }
  return index;
}

function buildSearchIndex(rows: Anime[]): SearchCatalogIndex {
  return {
    rows,
    popular: [...rows].sort((a, b) => (b.members ?? 0) - (a.members ?? 0) || b.community - a.community),
    text: new Map(rows.map((anime) => [anime.id, `${anime.title} ${anime.subtitle} ${anime.genres.join(" ")}`.toLowerCase()])),
  };
}
export function matchesCatalogTerm(index: SearchCatalogIndex, anime: Anime, term: string) {
  return !term || Boolean(index.text.get(anime.id)?.includes(term));
}

/** Mix broad popularity bands, keeping popular shows near the top and every title reachable on scroll. */
export function shufflePopularTitles(ranked: readonly Anime[], seed: number): Anime[] {
  const mixed = [...ranked];
  let randomState = seed >>> 0;
  for (let start = 0; start < mixed.length; start += 200) {
    for (let end = Math.min(start + 200, mixed.length) - 1; end > start; end--) {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      const next = start + Math.floor((randomState / 4294967296) * (end - start + 1));
      [mixed[end], mixed[next]] = [mixed[next], mixed[end]];
    }
  }
  return mixed;
}

export function catalogFailureMessage(hasFullCatalog: boolean) {
  return hasFullCatalog
    ? "Offline or unable to refresh. Showing the saved catalog; results may be out of date."
    : "The full catalog is unavailable. Showing a partial catalog; some titles may be missing.";
}
