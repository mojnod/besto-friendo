/** Pure helpers behind the onboarding showcase animations (no React, so they are easy to test). */

export const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);

/** The score a show would get if it sat in `slot` among rows scored `rowScores` (highest first). */
export function scoreForSlot(rowScores: readonly number[], slot: number): number {
  const s = Math.max(0, Math.min(rowScores.length, Math.round(slot)));
  const above = s > 0 ? rowScores[s - 1] : null;
  const below = s < rowScores.length ? rowScores[s] : null;
  const raw = above == null ? Math.min(10, (below ?? 9) + 0.5) : below == null ? Math.max(1, above - 0.5) : (above + below) / 2;
  return Math.round(raw * 4) / 4;
}

/** The score at a fractional slot mid-move, so a counter can follow the moving row. */
export function scoreAtPosition(rowScores: readonly number[], position: number): number {
  const p = Math.max(0, Math.min(rowScores.length, position));
  const low = Math.floor(p);
  const high = Math.ceil(p);
  if (low === high) return scoreForSlot(rowScores, low);
  const a = scoreForSlot(rowScores, low);
  const b = scoreForSlot(rowScores, high);
  return a + (b - a) * (p - low);
}

/** Where each existing row sits when the moving show is inserted at `featuredSlot`. */
export function rowSlots(rowCount: number, featuredSlot: number): number[] {
  return Array.from({ length: rowCount }, (_, index) => index < featuredSlot ? index : index + 1);
}

/** How many of a ring's `total` ticks are lit at `progress` (0 to 1). */
export function litTicks(progress: number, total: number): number {
  return Math.round(clamp01(progress) * total);
}

/** Each person's progress at overall time `t` (0 to 1): they finish one after another. */
export function staggeredProgress(t: number, index: number, spread = 0.08, span = 0.7): number {
  return easeOutCubic(clamp01((t * (1 + spread * 3) - index * spread) / span));
}

/** The index of the highest score; the first wins a tie. */
export function topIndex(scores: readonly number[]): number {
  let best = 0;
  scores.forEach((score, index) => { if (score > scores[best]) best = index; });
  return best;
}

export const easeInOutCubic = (t: number) => { const x = clamp01(t); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
/** Overshoots a little before settling, for pop-in effects. */
export const easeOutBack = (t: number) => { const c1 = 1.70158; const x = clamp01(t) - 1; return 1 + (c1 + 1) * x * x * x + c1 * x * x; };

export type Keyframe = readonly [time: number, value: number];

/** The value of a keyframe track at time `t`: it holds before the first and after the last, easing between. */
export function keyframeValue(frames: readonly Keyframe[], t: number, ease: (t: number) => number = easeInOutCubic): number {
  if (!frames.length) return 0;
  if (t <= frames[0][0]) return frames[0][1];
  for (let index = 1; index < frames.length; index += 1) {
    const [t1, v1] = frames[index];
    if (t <= t1) {
      const [t0, v0] = frames[index - 1];
      return t1 === t0 ? v1 : v0 + (v1 - v0) * ease((t - t0) / (t1 - t0));
    }
  }
  return frames[frames.length - 1][1];
}

/** A keyframe track as the piecewise-linear ranges an Animated interpolation can run on the native side. */
export function keyframeRanges(frames: readonly Keyframe[], ease: (t: number) => number = easeInOutCubic, steps = 8): { inputRange: number[]; outputRange: number[] } {
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  frames.forEach(([time, value], index) => {
    if (index === 0) { inputRange.push(time); outputRange.push(value); return; }
    const [t0] = frames[index - 1];
    for (let step = 1; step <= steps; step += 1) {
      const t = t0 + (time - t0) * (step / steps);
      inputRange.push(t);
      outputRange.push(keyframeValue(frames, step === steps ? time : t, ease));
    }
  });
  return { inputRange, outputRange };
}

export type PickableShow = { id: number; genres: readonly string[]; members?: number | null };

/** Genres the onboarding picker draws from, in the order it takes turns across them. */
export const PICKER_GENRES = [
  "Action", "Comedy", "Drama", "Fantasy", "Romance", "Sci-Fi", "Adventure", "Slice of Life", "Mystery", "Sports", "Supernatural", "Horror", "Music",
  "Psychological", "Mecha", "Historical", "Suspense", "Martial Arts", "Gourmet", "Military", "School", "Award Winning",
] as const;

/**
 * The shows to offer as "which have you watched": the most popular ones, spread across genres. It takes
 * turns over the genres, each time the most popular show it has not picked that has the genre, so the
 * first screenful is varied rather than twenty shonen; then fills up by popularity. Popularity is
 * member count, then catalogue order (which is by rank) when counts are missing or equal.
 */
export function pickOnboardingShows<T extends PickableShow>(shows: readonly T[], count = 24): T[] {
  const byPopularity = shows.map((show, index) => ({ show, index })).sort((a, b) => (b.show.members ?? 0) - (a.show.members ?? 0) || a.index - b.index).map((entry) => entry.show);
  const picked: T[] = [];
  const taken = new Set<number>();
  const take = (show: T) => { picked.push(show); taken.add(show.id); };
  let progressed = true;
  while (picked.length < count && progressed) {
    progressed = false;
    for (const genre of PICKER_GENRES) {
      if (picked.length >= count) break;
      const match = byPopularity.find((show) => !taken.has(show.id) && show.genres.includes(genre));
      if (match) { take(match); progressed = true; }
    }
  }
  for (const show of byPopularity) {
    if (picked.length >= count) break;
    if (!taken.has(show.id)) take(show);
  }
  return picked;
}

/**
 * Coming back from the sign-up after the last rating: the rating to reopen (the last one saved, or
 * the last pick) with its score, and the ratings without it. Null while some pick is still unrated
 * or nothing was picked, when there is nothing to reopen.
 */
export function reopenLastRating(ratings: Record<number, number>, selected: readonly number[], lastLockedId: number | null): { id: number; score: number; ratings: Record<number, number> } | null {
  if (!selected.length || selected.some((id) => ratings[id] == null)) return null;
  const id = lastLockedId != null && ratings[lastLockedId] != null && selected.includes(lastLockedId) ? lastLockedId : selected[selected.length - 1];
  const rest = { ...ratings };
  delete rest[id];
  return { id, score: ratings[id], ratings: rest };
}
