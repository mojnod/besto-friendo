import type { Anime, MediaKind } from "./anime";
import { predictScores } from "./besto-type/engine";
import { kindOf } from "./media-words";

/**
 * Pick Next: choosing what to watch (or read) next from a long watchlist, all on the phone.
 *
 *   Surprise Me   a random title from the watchlist, narrowed by genre, never the same one twice in a row and
 *                 not one of the last few until every title has had a turn.
 *   Smart Pick    the watchlist ranked by what the member would probably score each title (engine.ts
 *                 predictScore: their ratings against AniList's community scores, and how they rated similar
 *                 titles). Titles without enough evidence fall back to AniList's score, a little behind.
 */
export type PickSource = "planned" | "on_hold";
export type SmartPick = { anime: Anime; predicted: number | null; fit: number };

/** Titles that can be picked: on the watchlist (and On hold, if chosen), out already, in the chosen genres (any). */
export function pickPool(library: readonly Anime[], kind: MediaKind, genres: readonly string[], sources: readonly PickSource[] = ["planned"]): Anime[] {
  const wanted = new Set(genres);
  return library.filter((anime) => kindOf(anime) === kind && anime.status != null && (sources as readonly string[]).includes(anime.status) && !anime.unreleased
    && (!wanted.size || anime.genres.some((genre) => wanted.has(genre))));
}

/** Genres on the watchlist, most common first, with how many titles carry each. */
export function poolGenres(pool: readonly Anime[]): { genre: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const anime of pool) for (const genre of anime.genres) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  return [...counts].map(([genre, count]) => ({ genre, count })).sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre));
}

/**
 * A random title from the pool, avoiding the ones picked recently (`recent`, newest last) while others are left.
 * `random` returns [0, 1), for tests.
 */
export function surprisePick(pool: readonly Anime[], recent: readonly number[] = [], random: () => number = Math.random): Anime | null {
  if (!pool.length) return null;
  const seen = new Set(recent);
  const fresh = pool.filter((anime) => !seen.has(anime.id));
  // Everything had a turn: start over, but still not the one just shown.
  const choices = fresh.length ? fresh : pool.length > 1 ? pool.filter((anime) => anime.id !== recent[recent.length - 1]) : pool;
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
}

/** The pool ranked by predicted fit for this member, best first. `library` is their whole list (the ratings). */
export function smartPicks(pool: readonly Anime[], library: readonly Anime[]): SmartPick[] {
  const predictions = predictScores(pool, [...library]);
  return pool.map((anime) => {
    const predicted = predictions.get(anime.id)?.score ?? null;
    // No prediction: AniList's score stands in, half a point behind titles the member's own taste vouches for.
    const fit = predicted ?? (anime.community > 0 ? anime.community - 0.5 : 5);
    return { anime, predicted, fit };
  }).sort((a, b) => b.fit - a.fit || (b.anime.popularity ?? 0) - (a.anime.popularity ?? 0) || a.anime.id - b.anime.id);
}
