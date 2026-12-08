import {
  ARCHETYPE_BY_AXIS, AXES, FAMILIES, GENRE_WEIGHTS, TAG_WEIGHTS, TRAIT_BY_ID,
  type Archetype, type Axis, type AxisVector, type Family, type Trait, type TraitId,
} from "./taxonomy";

/**
 * Everything Besto Friendo works out about taste, on the phone, from AniList lists: a member's Besto Type (the
 * twelve archetype scores, primary and secondary), their fan-behaviour traits, how compatible two members are,
 * what a member would probably score a title, and which titles to recommend.
 *
 * No network and no imports beyond the taxonomy: the inputs are the titles already in the app (`Anime` from
 * anilist/media.ts satisfies TasteTitle), so the same code runs in the app and in node tests.
 */

export type TasteTitle = {
  id: number;
  title?: string;
  kind?: "anime" | "manga";
  /** The member's score, 1-10, or null. */
  score: number | null;
  /** App status: planned titles carry no taste signal. */
  status: "watching" | "completed" | "on_hold" | "dropped" | "planned" | null;
  watched?: number;
  episodes?: number;
  rewatches?: number;
  favorite?: boolean;
  genres?: string[];
  tags?: { name: string; rank: number; spoiler?: boolean }[];
  /** AniList score on 0-10. */
  community?: number;
  popularity?: number;
  year?: number;
  airing?: boolean;
  type?: string;
};

const zero = (): AxisVector => Object.fromEntries(AXES.map((axis) => [axis, 0])) as AxisVector;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// --- what a title is about ------------------------------------------------------------------------------------------

/** How much of each axis a title carries, from its genres and ranked tags, scaled so its strongest axis is 1. */
export function titleVector(title: Pick<TasteTitle, "genres" | "tags" | "type">): AxisVector {
  const vector = zero();
  for (const genre of title.genres ?? []) {
    for (const [axis, weight] of Object.entries(GENRE_WEIGHTS[genre] ?? {})) vector[axis as Axis] += weight ?? 0;
  }
  for (const tag of title.tags ?? []) {
    const weights = TAG_WEIGHTS[tag.name];
    if (!weights) continue;
    // A tag AniList ranks low for this title is a passing element, not what it is about.
    const strength = clamp((tag.rank ?? 0) / 100, 0, 1) ** 1.5 * 1.4;
    for (const [axis, weight] of Object.entries(weights)) vector[axis as Axis] += (weight ?? 0) * strength;
  }
  if (title.type === "Movie") vector.artistry += 0.15;
  const peak = Math.max(...AXES.map((axis) => vector[axis]));
  if (peak <= 0) return vector;
  for (const axis of AXES) vector[axis] = vector[axis] / peak;
  return vector;
}

/**
 * How much of their attention real AniList members give each axis: the average share, and how much it varies from
 * member to member. Measured on 60 public members who score their lists (42 anime lists, 21 manga lists; December
 * 2026, scripts/besto-type-eval). A member's type is how far their own share sits from the average, in that spread,
 * so a rare axis such as artistry needs a real lean to win and a common one such as action is not handed to everyone.
 */
export type TasteNorms = { mean: AxisVector; spread: AxisVector };
export const TASTE_NORMS: Record<"anime" | "manga", TasteNorms> = {
  anime: {
    mean: { strategy: 0.063, lore: 0.086, philosophy: 0.068, emotion: 0.107, romance: 0.077, comfort: 0.075, action: 0.157, fantasy: 0.158, comedy: 0.097, artistry: 0.015, thrills: 0.074, experimental: 0.024 },
    spread: { strategy: 0.012, lore: 0.013, philosophy: 0.015, emotion: 0.018, romance: 0.030, comfort: 0.024, action: 0.038, fantasy: 0.039, comedy: 0.025, artistry: 0.008, thrills: 0.017, experimental: 0.011 },
  },
  manga: {
    mean: { strategy: 0.056, lore: 0.076, philosophy: 0.071, emotion: 0.116, romance: 0.099, comfort: 0.068, action: 0.153, fantasy: 0.156, comedy: 0.086, artistry: 0.019, thrills: 0.081, experimental: 0.019 },
    spread: { strategy: 0.015, lore: 0.017, philosophy: 0.024, emotion: 0.032, romance: 0.054, comfort: 0.030, action: 0.045, fantasy: 0.063, comedy: 0.040, artistry: 0.010, thrills: 0.033, experimental: 0.009 },
  },
};

/** Norms for a library that mixes anime and manga, in proportion. */
export function mixNorms(animeShare: number): TasteNorms {
  const mean = zero(), spread = zero();
  for (const axis of AXES) {
    mean[axis] = TASTE_NORMS.anime.mean[axis] * animeShare + TASTE_NORMS.manga.mean[axis] * (1 - animeShare);
    spread[axis] = TASTE_NORMS.anime.spread[axis] * animeShare + TASTE_NORMS.manga.spread[axis] * (1 - animeShare);
  }
  return { mean, spread };
}

// --- a member's ratings ---------------------------------------------------------------------------------------------

type ScoreStats = { mean: number; spread: number; count: number };

export function scoreStats(titles: TasteTitle[]): ScoreStats {
  const scores = titles.map((title) => title.score).filter((score): score is number => score != null && score > 0);
  if (!scores.length) return { mean: 7, spread: 1.5, count: 0 };
  const mean = scores.reduce((total, score) => total + score, 0) / scores.length;
  const variance = scores.reduce((total, score) => total + (score - mean) ** 2, 0) / scores.length;
  return { mean, spread: Math.max(0.75, Math.sqrt(variance)), count: scores.length };
}

/** How far above (positive) or below the member's own average this score sits, in their own spread. */
const leaning = (score: number | null, stats: ScoreStats) => score == null || score <= 0 ? null : clamp((score - stats.mean) / stats.spread, -2.5, 2.5);

/** How much a list entry says about taste, before its score: finishing says more than dropping. */
export function engagement(title: TasteTitle): number {
  let base: number;
  switch (title.status) {
    case "completed": base = 1; break;
    case "watching": {
      const share = title.episodes && title.episodes > 0 && title.watched != null ? title.watched / title.episodes : 0.5;
      base = 0.4 + 0.4 * clamp(share, 0, 1);
      break;
    }
    case "on_hold": base = 0.35; break;
    case "dropped": base = 0.15; break;
    case "planned": base = 0; break;
    default: base = title.score != null ? 1 : 0;
  }
  if (base === 0 && !title.favorite) return 0;
  return base + (title.favorite ? 0.8 : 0) + Math.min(0.9, (title.rewatches ?? 0) * 0.3);
}

/** Titles that count toward a Besto Type: anything watched, read, rated or favourited (not just planned). */
export function tasteCount(library: TasteTitle[]): number {
  return library.filter((title) => engagement(title) > 0).length;
}

// --- Besto Type -----------------------------------------------------------------------------------------------------

export type Confidence = "none" | "provisional" | "confident";
export const BESTO_TYPE_MIN_TITLES = 10;
export const BESTO_TYPE_CONFIDENT_TITLES = 25;

export type BestoType = {
  /**
   * 0-100 per axis: how much more (or less) of it the member watches or reads than a typical AniList member, with
   * liked titles counting for more. 50 is typical. This is what names the type and draws the radar.
   */
  axes: AxisVector;
  /**
   * 0-100 per axis: how the member rates titles strong in it against their own average. 50 is neutral. This is the
   * part that predicts what they will enjoy (scripts/besto-type-eval), so recommendations and compatibility use it.
   */
  likes: AxisVector;
  ranked: { archetype: Archetype; score: number }[];
  primary: Archetype;
  secondary: Archetype;
  families: { family: Family; score: number }[];
  /** Titles that informed it. */
  basis: number;
  confidence: Confidence;
  /** Raw preference lean per axis (-2.5..2.5), used for compatibility. */
  lean: AxisVector;
};

export function computeBestoType(titles: TasteTitle[], norms: TasteNorms = TASTE_NORMS.anime): BestoType {
  const stats = scoreStats(titles);
  const exposure = zero();
  const preferenceSum = zero();
  const preferenceWeight = zero();
  let attention = 0;
  let basis = 0;
  for (const title of titles) {
    const e = engagement(title);
    if (e <= 0) continue;
    const vector = titleVector(title);
    const mass = AXES.reduce((total, axis) => total + vector[axis], 0);
    if (!mass) continue;
    basis++;
    const lean = leaning(title.score, stats);
    // Liked titles count for more of the member's attention, disliked ones for less.
    const weight = e * Math.max(0.05, 1 + 0.4 * (lean ?? 0));
    for (const axis of AXES) {
      exposure[axis] += weight * vector[axis] / mass;
      if (lean != null) { preferenceSum[axis] += lean * vector[axis]; preferenceWeight[axis] += vector[axis]; }
    }
    attention += weight;
  }
  const axes = zero();
  const likes = zero();
  const lean = zero();
  const exact = zero();
  for (const axis of AXES) {
    const share = attention > 0 ? exposure[axis] / attention : norms.mean[axis];
    // How many spreads from a typical member, softly capped near 2.5 so an unusual list does not pin axes at 0 or
    // 100, then pulled toward the middle when there are few titles rather than over-reading a handful.
    const z = (share - norms.mean[axis]) / norms.spread[axis];
    const distinct = 2.5 * Math.tanh(z / 2.5) * basis / (basis + 8);
    exact[axis] = 100 / (1 + Math.exp(-0.9 * distinct));
    axes[axis] = Math.round(exact[axis]);
    // Shrunk toward neutral by the "+ 2": an axis seen in a couple of titles says little.
    lean[axis] = preferenceSum[axis] / (preferenceWeight[axis] + 2);
    likes[axis] = Math.round(100 / (1 + Math.exp(-2.5 * lean[axis])));
  }
  // Ordered on the unrounded scores, so two archetypes that round alike are still told apart.
  const ranked = AXES.map((axis) => ({ archetype: ARCHETYPE_BY_AXIS[axis], score: axes[axis] }))
    .sort((a, b) => exact[b.archetype.axis] - exact[a.archetype.axis] || AXES.indexOf(a.archetype.axis) - AXES.indexOf(b.archetype.axis));
  const families = FAMILIES.map((family) => {
    const members = ranked.filter((entry) => entry.archetype.family === family.id);
    return { family, score: Math.round(members.reduce((total, entry) => total + entry.score, 0) / members.length) };
  }).sort((a, b) => b.score - a.score);
  return {
    axes, likes, ranked, primary: ranked[0].archetype, secondary: ranked[1].archetype, families, basis, lean,
    confidence: basis < BESTO_TYPE_MIN_TITLES ? "none" : basis < BESTO_TYPE_CONFIDENT_TITLES ? "provisional" : "confident",
  };
}

// --- traits ---------------------------------------------------------------------------------------------------------

export type TraitResult = { trait: Trait; strength: number; evidence: string };

/** Base title for franchise grouping: "Attack on Titan Season 3 Part 2" and "Attack on Titan: Final" are one. */
export function franchiseKey(title: string): string {
  return title.toLowerCase()
    .replace(/[:\-–—(].*$/, "")
    .replace(/\b(season|part|cour|movie|the movie|film|ova|ona|specials?|final|2nd|3rd|\d+th|ii+|iv|vi*)\b.*$/g, "")
    .replace(/\s+\d+\s*$/, "")
    .replace(/[^a-z0-9 ]/g, "")
    .trim();
}

export function detectTraits(titles: TasteTitle[], now = new Date()): TraitResult[] {
  const listed = titles.filter((title) => title.status !== "planned" && title.status != null || title.score != null);
  const scored = listed.filter((title) => title.score != null && title.score > 0);
  const stats = scoreStats(scored);
  const results: TraitResult[] = [];
  const add = (id: TraitId, strength: number, evidence: string) => { if (strength > 0) results.push({ trait: TRAIT_BY_ID[id], strength: clamp(strength, 0, 1), evidence }); };
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  if (listed.length < 8) return [];

  const liked = scored.filter((title) => title.score! >= Math.max(stats.mean, 7));
  const hidden = liked.filter((title) => (title.popularity ?? Infinity) < 25_000);
  if (liked.length >= 6) add("hidden-gem-hunter", (hidden.length / liked.length - 0.12) / 0.25, `${pct(hidden.length / liked.length)} of the titles you rate highly are lesser-known`);

  const year = now.getFullYear();
  const anime = listed.filter((title) => title.kind !== "manga");
  const recent = anime.filter((title) => (title.year ?? 0) >= year - 1);
  const airingNow = anime.filter((title) => title.airing && (title.status === "watching" || title.status === "on_hold"));
  if (anime.length >= 8) add("seasonal-addict", Math.max((recent.length / anime.length - 0.15) / 0.25, (airingNow.length - 2) / 5), `${airingNow.length} airing now, ${recent.length} from the last two years`);

  const manga = listed.filter((title) => title.kind === "manga");
  if (manga.length >= 10) add("manga-purist", (manga.length / Math.max(1, anime.length) - 0.6) / 0.8, `${manga.length} manga against ${anime.length} anime`);

  if (scored.length >= 15) {
    const top = scored.filter((title) => title.score! >= 9).length / scored.length;
    add("certified-critic", Math.max((7 - stats.mean) / 1.2, (0.06 - top) / 0.06 * (stats.mean < 7.6 ? 1 : 0)), `Average score ${stats.mean.toFixed(1)}, ${pct(top)} at 9 or above`);
    const low = scored.filter((title) => title.score! <= 5).length / scored.length;
    add("easy-enjoyer", (stats.mean - 7.7) / 0.8 + (low < 0.04 ? 0.25 : 0), `Average score ${stats.mean.toFixed(1)}, only ${pct(low)} at 5 or below`);
  }

  const completed = listed.filter((title) => title.status === "completed").length;
  const dropped = listed.filter((title) => title.status === "dropped").length;
  if (completed >= 25) add("completionist", (0.06 - dropped / Math.max(1, completed + dropped)) / 0.05, `${dropped} dropped against ${completed} completed`);

  const dated = listed.filter((title) => title.year);
  const old = dated.filter((title) => title.year! < 2006);
  if (dated.length >= 12) add("old-school", (old.length / dated.length - 0.15) / 0.2, `${pct(old.length / dated.length)} from before 2006`);

  const genreCounts = new Map<string, number>();
  for (const title of listed) for (const genre of title.genres ?? []) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
  const total = [...genreCounts.values()].reduce((sum, count) => sum + count, 0);
  if (genreCounts.size >= 6 && listed.length >= 20) {
    const entropy = -[...genreCounts.values()].reduce((sum, count) => sum + (count / total) * Math.log(count / total), 0) / Math.log(genreCounts.size);
    add("genre-hopper", (entropy - 0.82) / 0.1, `${genreCounts.size} genres, spread evenly`);
  }

  const franchises = new Map<string, number>();
  for (const title of listed) if (title.title) { const key = franchiseKey(title.title); if (key.length >= 3) franchises.set(key, (franchises.get(key) ?? 0) + 1); }
  const deep = [...franchises.values()].filter((count) => count >= 3);
  const biggest = Math.max(0, ...franchises.values());
  if (listed.length >= 15) add("loyalist", Math.max((deep.length - 2) / 4, (biggest - 5) / 6), `${deep.length} franchises followed three or more entries deep`);

  const rewatched = listed.filter((title) => (title.rewatches ?? 0) > 0).length;
  if (completed >= 10) add("rewatcher", Math.max((rewatched - 2) / 6, (rewatched / Math.max(1, completed) - 0.06) / 0.1), `${rewatched} titles rewatched or reread`);

  return results.filter((result) => result.strength >= 0.5).sort((a, b) => b.strength - a.strength);
}

// --- the whole profile ----------------------------------------------------------------------------------------------

export type BestoProfile = {
  overall: BestoType;
  anime: BestoType | null;
  manga: BestoType | null;
  traits: TraitResult[];
  /** "The Hypebeast × Romantic" */
  name: string;
};

export function computeBestoProfile(titles: TasteTitle[], now = new Date()): BestoProfile {
  const animeTitles = titles.filter((title) => title.kind !== "manga");
  const mangaTitles = titles.filter((title) => title.kind === "manga");
  const anime = animeTitles.length ? computeBestoType(animeTitles, TASTE_NORMS.anime) : null;
  const manga = mangaTitles.length ? computeBestoType(mangaTitles, TASTE_NORMS.manga) : null;
  const overall = computeBestoType(titles, mixNorms(animeTitles.length / Math.max(1, titles.length)));
  const animeReady = anime && anime.confidence !== "none";
  const mangaReady = manga && manga.confidence !== "none";
  const name = animeReady && mangaReady && anime.primary.id !== manga.primary.id
    ? `${anime.primary.name} × ${manga.primary.short}`
    : `${overall.primary.name} × ${overall.secondary.short}`;
  return { overall, anime, manga, traits: detectTraits(titles, now), name };
}

// --- compatibility ----------------------------------------------------------------------------------------------------

export type CompatibilityBand = "vhigh" | "high" | "mid" | "low" | "vlow";
export const COMPATIBILITY_WEIGHTS = { ratings: 0.35, archetypes: 0.30, themes: 0.25, favourites: 0.10 } as const;

export function compatibilityBand(percent: number): CompatibilityBand {
  return percent >= 80 ? "vhigh" : percent >= 65 ? "high" : percent >= 50 ? "mid" : percent >= 35 ? "low" : "vlow";
}

export type Compatibility = {
  percent: number;
  band: CompatibilityBand;
  factors: {
    ratings: { score: number; shared: number } | null;
    archetypes: { score: number } | null;
    themes: { score: number } | null;
    favourites: { score: number; shared: number } | null;
  };
  /** Titles both rate well above their own average. */
  sharedLoves: number[];
  /** Shared titles where the two disagree most: [id, my score, their score]. */
  biggestGaps: [number, number, number][];
  /** Where they are strong and you are not, and the reverse: the "complementary taste" part. */
  theyIntroduce: Axis[];
  youIntroduce: Axis[];
  /** Their titles in the axes they could introduce, that are not on your list, best first. */
  theirPicks: number[];
};

export type CompatibilityInput = {
  titles: TasteTitle[];
  type?: BestoType | null;
  favouriteCharacters?: number[];
};

function cosine(a: number[], b: number[]): number | null {
  let dot = 0, na = 0, nb = 0;
  for (let index = 0; index < a.length; index++) { dot += a[index] * b[index]; na += a[index] ** 2; nb += b[index] ** 2; }
  if (na === 0 || nb === 0) return null;
  return dot / Math.sqrt(na * nb);
}

/** Preference per genre and tag: attention given to each, liked titles weighted up (a share that sums to 1). */
function themeVector(titles: TasteTitle[]): Map<string, number> {
  const stats = scoreStats(titles);
  const totals = new Map<string, number>();
  let sum = 0;
  for (const title of titles) {
    const e = engagement(title);
    if (e <= 0) continue;
    const weight = e * Math.max(0.05, 1 + 0.5 * (leaning(title.score, stats) ?? 0));
    const keys = [...(title.genres ?? []).map((genre) => `g:${genre}`), ...(title.tags ?? []).filter((tag) => tag.rank >= 60).map((tag) => `t:${tag.name}`)];
    for (const key of keys) { totals.set(key, (totals.get(key) ?? 0) + weight); sum += weight; }
  }
  if (sum > 0) for (const [key, value] of totals) totals.set(key, value / sum);
  return totals;
}

export function computeCompatibility(me: CompatibilityInput, them: CompatibilityInput): Compatibility {
  const myStats = scoreStats(me.titles);
  const theirStats = scoreStats(them.titles);
  const theirs = new Map(them.titles.map((title) => [title.id, title]));
  const mine = new Map(me.titles.map((title) => [title.id, title]));

  // 1. Rating agreement on shared titles, each score read against its rater's own average.
  let agreement = 0, shared = 0;
  const sharedLoves: number[] = [];
  const gaps: [number, number, number][] = [];
  for (const title of me.titles) {
    const other = theirs.get(title.id);
    if (!other || title.score == null || other.score == null || title.score <= 0 || other.score <= 0) continue;
    shared++;
    const difference = Math.abs((title.score - myStats.mean) - (other.score - theirStats.mean));
    agreement += Math.max(0, 1 - difference / 4);
    if (title.score - myStats.mean > 0.6 * myStats.spread && other.score - theirStats.mean > 0.6 * theirStats.spread) sharedLoves.push(title.id);
    gaps.push([title.id, title.score, other.score]);
  }
  // Few shared ratings say little: lean toward a neutral 0.5 until there are some.
  const ratings = shared ? { score: (agreement + 0.5 * 4) / (shared + 4), shared } : null;

  // 2. Archetype similarity: the shapes of the two Besto Types (what each watches and what each rates up), from the middle.
  const myType = me.type ?? (me.titles.length ? computeBestoType(me.titles) : null);
  const theirType = them.type ?? (them.titles.length ? computeBestoType(them.titles) : null);
  let archetypes: { score: number } | null = null;
  if (myType && theirType && myType.confidence !== "none" && theirType.confidence !== "none") {
    const shape = (type: BestoType) => [...AXES.map((axis) => type.axes[axis] - 50), ...AXES.map((axis) => type.likes[axis] - 50)];
    const similarity = cosine(shape(myType), shape(theirType));
    archetypes = { score: similarity == null ? 0.5 : (similarity + 1) / 2 };
  }

  // 3. Theme and genre preferences.
  const myThemes = themeVector(me.titles);
  const theirThemes = themeVector(them.titles);
  const keys = [...new Set([...myThemes.keys(), ...theirThemes.keys()])];
  const themeSimilarity = cosine(keys.map((key) => myThemes.get(key) ?? 0), keys.map((key) => theirThemes.get(key) ?? 0));
  // Raw cosine between two anime fans is rarely below 0.5 (everyone watches some action); stretch the useful range.
  const themes = themeSimilarity == null ? null : { score: clamp((themeSimilarity - 0.45) / 0.5, 0, 1) };

  // 4. Favourite titles and characters, with half credit for one's favourite the other rated highly.
  const myFavourites = me.titles.filter((title) => title.favorite).map((title) => title.id);
  const theirFavourites = them.titles.filter((title) => title.favorite).map((title) => title.id);
  let favourites: { score: number; shared: number } | null = null;
  const myCharacters = me.favouriteCharacters ?? [];
  const theirCharacters = them.favouriteCharacters ?? [];
  if ((myFavourites.length || myCharacters.length) && (theirFavourites.length || theirCharacters.length)) {
    const theirFavouriteSet = new Set(theirFavourites);
    const theirCharacterSet = new Set(theirCharacters);
    const both = myFavourites.filter((id) => theirFavouriteSet.has(id)).length + myCharacters.filter((id) => theirCharacterSet.has(id)).length;
    const soft = myFavourites.filter((id) => !theirFavouriteSet.has(id) && (theirs.get(id)?.score ?? 0) >= 8).length
      + theirFavourites.filter((id) => !myFavourites.includes(id) && (mine.get(id)?.score ?? 0) >= 8).length;
    const smaller = Math.max(1, Math.min(myFavourites.length + myCharacters.length, theirFavourites.length + theirCharacters.length));
    favourites = { score: clamp((both + 0.5 * soft) / Math.min(smaller, 6), 0, 1), shared: both };
  }

  const parts: [number, number][] = [];
  if (ratings) parts.push([COMPATIBILITY_WEIGHTS.ratings, ratings.score]);
  if (archetypes) parts.push([COMPATIBILITY_WEIGHTS.archetypes, archetypes.score]);
  if (themes) parts.push([COMPATIBILITY_WEIGHTS.themes, themes.score]);
  if (favourites) parts.push([COMPATIBILITY_WEIGHTS.favourites, favourites.score]);
  const weight = parts.reduce((total, [w]) => total + w, 0);
  const percent = weight > 0 ? Math.round(100 * parts.reduce((total, [w, s]) => total + w * s, 0) / weight) : 50;

  const theyIntroduce = myType && theirType ? AXES.filter((axis) => theirType.axes[axis] >= 65 && myType.axes[axis] <= 45).sort((a, b) => theirType.axes[b] - theirType.axes[a]) : [];
  const youIntroduce = myType && theirType ? AXES.filter((axis) => myType.axes[axis] >= 65 && theirType.axes[axis] <= 45).sort((a, b) => myType.axes[b] - myType.axes[a]) : [];
  const theirPicks = theyIntroduce.length ? them.titles
    .filter((title) => !mine.has(title.id) && title.score != null && title.score - theirStats.mean >= 0.5 * theirStats.spread)
    .map((title) => ({ id: title.id, fit: theyIntroduce.reduce((total, axis) => total + titleVector(title)[axis], 0) * (title.score ?? 0) }))
    .filter((entry) => entry.fit > 0)
    .sort((a, b) => b.fit - a.fit)
    .slice(0, 12)
    .map((entry) => entry.id) : [];

  return {
    percent, band: compatibilityBand(percent),
    factors: { ratings, archetypes, themes, favourites },
    sharedLoves,
    biggestGaps: gaps.sort((a, b) => Math.abs(b[1] - b[2]) - Math.abs(a[1] - a[2])).slice(0, 8),
    theyIntroduce, youIntroduce, theirPicks,
  };
}

// --- score prediction ----------------------------------------------------------------------------------------------------

export type PredictionAnchor = { id: number; score: number; place: "nearest" | "above" | "below" };
export type Prediction = { score: number; basis: number; anchors: PredictionAnchor[] };
export const PREDICTION_MIN_RATINGS = 15;

/** Similarity between two titles from their genres and tags (0-1), with a bonus when AniList users recommend one for the other. */
export function titleSimilarity(a: TasteTitle, b: TasteTitle, recommended = 0): number {
  const keysA = new Map<string, number>();
  const keysB = new Map<string, number>();
  for (const genre of a.genres ?? []) keysA.set(`g:${genre}`, 0.6);
  for (const genre of b.genres ?? []) keysB.set(`g:${genre}`, 0.6);
  for (const tag of a.tags ?? []) if (!tag.spoiler) keysA.set(`t:${tag.name}`, tag.rank / 100);
  for (const tag of b.tags ?? []) if (!tag.spoiler) keysB.set(`t:${tag.name}`, tag.rank / 100);
  const keys = [...new Set([...keysA.keys(), ...keysB.keys()])];
  const similarity = cosine(keys.map((key) => keysA.get(key) ?? 0), keys.map((key) => keysB.get(key) ?? 0)) ?? 0;
  return clamp(similarity + Math.min(0.3, recommended / 200), 0, 1);
}

/**
 * What the member would probably score `target`, from how they score relative to AniList's community and how they
 * scored the titles most like it:
 *
 *   prediction = a + b·community(target) + Σ similarity·leftover / (Σ similarity + 1)
 *
 * where a + b·community is a line fitted through the member's own scores against AniList's (pulled toward
 * "same as the community, shifted by the member's average"), and a leftover is how far a rated title landed from
 * that line. Null when there is not enough to stand behind: under 15 ratings, or too little similar evidence.
 * `recommendations` maps a title id to how many AniList users recommend it alongside the target.
 */
export function predictScore(target: TasteTitle, library: TasteTitle[], recommendations: Map<number, number> = new Map()): Prediction | null {
  const rated = library.filter((title) => title.id !== target.id && title.score != null && title.score > 0 && (title.community ?? 0) > 0);
  if (rated.length < PREDICTION_MIN_RATINGS || !(target.community && target.community > 0)) return null;
  const meanScore = rated.reduce((total, title) => total + title.score!, 0) / rated.length;
  const meanCommunity = rated.reduce((total, title) => total + title.community!, 0) / rated.length;
  let covariance = 0, variance = 0;
  for (const title of rated) { covariance += (title.community! - meanCommunity) * (title.score! - meanScore); variance += (title.community! - meanCommunity) ** 2; }
  // Ridge toward a slope of 1: a member with few ratings is assumed to follow the community's ordering.
  const ridge = 4;
  const slope = clamp((covariance + ridge * 1) / (variance + ridge), 0.2, 2);
  const intercept = meanScore - slope * meanCommunity;
  const line = (community: number) => intercept + slope * community;
  const neighbours = rated
    .map((title) => ({ title, similarity: titleSimilarity(target, title, recommendations.get(title.id) ?? 0), leftover: title.score! - line(title.community!) }))
    .filter((entry) => entry.similarity > 0.2)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 30);
  const weight = neighbours.reduce((total, entry) => total + entry.similarity, 0);
  const basis = neighbours.filter((entry) => entry.similarity > 0.35).length;
  if (weight < 0.75 || basis < 5) return null;
  const lean = neighbours.reduce((total, entry) => total + entry.similarity * entry.leftover, 0) / (weight + 1);
  const score = Math.round(clamp(line(target.community) + lean, 1, 10) * 4) / 4;
  return { score, basis, anchors: anchorsFor(score, rated, neighbours) };
}

/** The member's closest rated title to the prediction, and the closest above and below it, for a quick sanity check. */
function anchorsFor(score: number, rated: TasteTitle[], neighbours: { title: TasteTitle; similarity: number }[]): PredictionAnchor[] {
  const similarity = new Map(neighbours.map((entry) => [entry.title.id, entry.similarity]));
  const order = (a: TasteTitle, b: TasteTitle) => (similarity.get(b.id) ?? 0) - (similarity.get(a.id) ?? 0);
  const nearest = [...rated].sort((a, b) => Math.abs(a.score! - score) - Math.abs(b.score! - score) || order(a, b))[0];
  if (!nearest) return [];
  const above = rated.filter((title) => title.score! > nearest.score!).sort((a, b) => a.score! - b.score! || order(a, b))[0];
  const below = rated.filter((title) => title.score! < nearest.score!).sort((a, b) => b.score! - a.score! || order(a, b))[0];
  return [
    ...(above ? [{ id: above.id, score: above.score!, place: "above" as const }] : []),
    { id: nearest.id, score: nearest.score!, place: "nearest" as const },
    ...(below ? [{ id: below.id, score: below.score!, place: "below" as const }] : []),
  ];
}

// --- recommendations -------------------------------------------------------------------------------------------------

export type RecommendationCandidate = {
  title: TasteTitle;
  /** Titles on the member's list that AniList users recommend this one for, with how many recommend it. */
  sources: { id: number; rating: number }[];
};

export type RankedRecommendation = {
  id: number;
  score: number;
  predicted: number | null;
  reason: { kind: "because"; sourceId: number } | { kind: "archetype"; axis: Axis } | { kind: "popular" };
  /** The archetype this title fits best for the member, whatever the headline reason; null when it fits none. */
  fitAxis: Axis | null;
};

/**
 * Orders candidate titles for the member. Each candidate scores on:
 *   - recommendation strength from titles the member liked (AniList community recommendations, weighted by how much
 *     the member liked the source),
 *   - fit with their Besto Type (the candidate's axes against the member's strongest ones),
 *   - their predicted score where one can be made, otherwise AniList's score,
 * and the reason shown is whichever counted most.
 */
export function rankRecommendations(candidates: RecommendationCandidate[], library: TasteTitle[], type: BestoType | null, limit = 30): RankedRecommendation[] {
  const listed = new Set(library.filter((title) => title.status != null || title.score != null).map((title) => title.id));
  const stats = scoreStats(library);
  const byId = new Map(library.map((title) => [title.id, title]));
  const ranked: RankedRecommendation[] = [];
  const seen = new Set<number>();
  for (const candidate of candidates) {
    const { title } = candidate;
    if (listed.has(title.id) || seen.has(title.id)) continue;
    seen.add(title.id);
    let strength = 0;
    let bestSource: { id: number; value: number } | null = null;
    for (const source of candidate.sources) {
      const liked = byId.get(source.id);
      const lean = leaning(liked?.score ?? null, stats) ?? (liked?.status === "completed" ? 0.3 : 0);
      if (lean <= 0) continue;
      const value = lean * Math.log1p(Math.max(0, source.rating));
      strength += value;
      if (!bestSource || value > bestSource.value) bestSource = { id: source.id, value };
    }
    const vector = titleVector(title);
    let fit = 0;
    let bestAxis: Axis | null = null;
    if (type && type.confidence !== "none") {
      // What they rate up predicts enjoyment; what they watch most is a lighter second signal.
      const pull = (axis: Axis) => vector[axis] * ((type.likes[axis] - 50) + 0.4 * (type.axes[axis] - 50)) / 50;
      for (const axis of AXES) {
        fit += pull(axis);
        if (!bestAxis || pull(axis) > pull(bestAxis)) bestAxis = axis;
      }
    }
    const prediction = predictScore(title, library);
    const quality = (prediction?.score ?? title.community ?? 6.5) - 6.5;
    const score = 1.2 * Math.min(4, strength) + 1.0 * fit + 0.8 * quality + 0.1 * Math.log10(Math.max(10, title.popularity ?? 10));
    const reason: RankedRecommendation["reason"] = bestSource && 1.2 * Math.min(4, strength) >= fit
      ? { kind: "because", sourceId: bestSource.id }
      : bestAxis && fit > 0.2 ? { kind: "archetype", axis: bestAxis } : { kind: "popular" };
    ranked.push({ id: title.id, score, predicted: prediction?.score ?? null, reason, fitAxis: bestAxis && fit > 0.2 ? bestAxis : null });
  }
  return ranked.sort((a, b) => b.score - a.score).slice(0, limit);
}
