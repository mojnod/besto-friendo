/** The first few genres, joined for one quiet line under a title. */
export function genreLine(genres: readonly string[] | undefined, count = 3) {
  return genres?.length ? genres.slice(0, count).join(" · ") : "";
}

/** Year and airing state; the year is left out where the page already says which season it is. */
export function metaLine(item: { year?: number | null; airing?: boolean }, showYear: boolean) {
  const parts = [showYear && item.year ? String(item.year) : "", item.airing ? "Airing" : ""].filter(Boolean);
  return parts.join(" · ");
}

/** A poster card's one line under its title: year (and airing), then the first genres, with nothing left over when a part is missing. */
export function cardMetaLine(item: { year?: number | null; airing?: boolean; genres?: readonly string[] }, showYear: boolean, genreCount = 2) {
  return [metaLine(item, showYear), genreLine(item.genres, genreCount)].filter(Boolean).join(" · ");
}
