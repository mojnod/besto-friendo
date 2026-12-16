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
  /**
   * Which series (story) the title belongs to, from AniList's sequel/prequel relations when the app knows them
   * (../series.ts). Without it, seasons are matched by title (franchiseKey).
   */
  series?: string;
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

/** Unlocking counts ratings. Unrated titles can still inform the axes. */
export function tasteCount(library: TasteTitle[]): number {
  return library.filter((title) => (title.score ?? 0) > 0).length;
}

// --- Besto Type -----------------------------------------------------------------------------------------------------

export type Confidence = "none" | "provisional" | "confident";
export const BESTO_TYPE_MIN_TITLES = 20;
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

// --- series -----------------------------------------------------------------------------------------------------------

/** The series a title counts toward: AniList's relations when known, else its title without "Season 2" and the like. */
export function seriesKeyOf(title: Pick<TasteTitle, "id" | "title" | "kind" | "series">): string {
  if (title.series) return title.series;
  const key = title.title ? franchiseKey(title.title) : "";
  // Very short keys ("re" from "Re:Zero") would join unrelated shows.
  return key.length >= 4 ? `${title.kind ?? "anime"}:${key}` : `id:${title.id}`;
}

/**
 * How much each title counts, so long-running series do not outweigh everything else: a shonen with eight seasons
 * and a romance with one each say about as much about taste. Each of a series' n titles counts
 * (1 + 0.5·log2 n) / n, so the whole series grows slowly with its length (one season 1, two 1.5, four 2, eight 2.5)
 * instead of n times over.
 */
export function seriesShares(titles: readonly TasteTitle[]): Map<TasteTitle, number> {
  const sizes = new Map<string, number>();
  const keys = new Map<TasteTitle, string>();
  for (const title of titles) {
    if (engagement(title) <= 0) continue;
    const key = seriesKeyOf(title);
    keys.set(title, key);
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  const shares = new Map<TasteTitle, number>();
  for (const [title, key] of keys) {
    const n = sizes.get(key) ?? 1;
    shares.set(title, n <= 1 ? 1 : (1 + 0.5 * Math.log2(n)) / n);
  }
  return shares;
}

export function computeBestoType(titles: TasteTitle[], norms: TasteNorms = TASTE_NORMS.anime): BestoType {
  const stats = scoreStats(titles);
  const shares = seriesShares(titles);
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
    // Liked titles count for more of the member's attention, disliked ones for less; a series' seasons share theirs.
    const share = shares.get(title) ?? 1;
    const weight = e * Math.max(0.05, 1 + 0.4 * (lean ?? 0)) * share;
    for (const axis of AXES) {
      exposure[axis] += weight * vector[axis] / mass;
      if (lean != null) { preferenceSum[axis] += lean * vector[axis] * share; preferenceWeight[axis] += vector[axis] * share; }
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
    confidence: tasteCount(titles) < BESTO_TYPE_MIN_TITLES ? "none" : basis < BESTO_TYPE_CONFIDENT_TITLES ? "provisional" : "confident",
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
  // Only titles with engagement and a usable vector contribute to the radar.
  // A long plan-to-read list must not move an anime viewer toward manga norms.
  const animeBasis = anime?.basis ?? 0;
  const basis = animeBasis + (manga?.basis ?? 0);
  const overall = computeBestoType(titles, mixNorms(basis ? animeBasis / basis : 1));
  const name = `${overall.primary.name} × ${overall.secondary.short}`;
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

/** Preference per genre and tag: attention given to each, liked titles weighted up (a share that sums to 1). */
function themeVector(titles: TasteTitle[], stats: ScoreStats = scoreStats(titles)): FeatureVector {
  const totals = new Map<string, number>();
  let sum = 0;
  for (const title of titles) {
    const e = engagement(title);
    if (e <= 0) continue;
    const weight = e * Math.max(0.05, 1 + 0.5 * (leaning(title.score, stats) ?? 0));
    for (const genre of title.genres ?? []) {
      const key = `g:${genre}`;
      totals.set(key, (totals.get(key) ?? 0) + weight);
      sum += weight;
    }
    for (const tag of title.tags ?? []) {
      if (tag.rank < 60) continue;
      const key = `t:${tag.name}`;
      totals.set(key, (totals.get(key) ?? 0) + weight);
      sum += weight;
    }
  }
  let normSq = 0;
  if (sum > 0) {
    for (const [key, value] of totals) {
      const normalized = value / sum;
      totals.set(key, normalized);
      normSq += normalized * normalized;
    }
  }
  return { weights: totals, norm: Math.sqrt(normSq) };
}

type PreparedCompatibility = {
  titles: TasteTitle[];
  stats: ScoreStats;
  byId: Map<number, TasteTitle>;
  type: BestoType | null;
  themes: FeatureVector;
  favourites: number[];
  favouriteSet: Set<number>;
  characters: number[];
  characterSet: Set<number>;
};

const preparedCompatibility = new WeakMap<CompatibilityInput, PreparedCompatibility>();

function buildPreparedCompatibility(input: CompatibilityInput): PreparedCompatibility {
  const existing = preparedCompatibility.get(input);
  if (existing) return existing;
  const stats = scoreStats(input.titles);
  const byId = new Map<number, TasteTitle>();
  const favourites: number[] = [];
  for (const title of input.titles) {
    byId.set(title.id, title);
    if (title.favorite) favourites.push(title.id);
  }
  const characters = input.favouriteCharacters ?? [];
  return {
    titles: input.titles,
    stats,
    byId,
    type: input.type ?? (input.titles.length ? computeBestoType(input.titles) : null),
    themes: themeVector(input.titles, stats),
    favourites,
    favouriteSet: new Set(favourites),
    characters,
    characterSet: new Set(characters),
  };
}

/** Precomputes stats, id index, and theme vector once when comparing one member against many candidates. */
export function prepareCompatibility(input: CompatibilityInput): CompatibilityInput {
  const prepared = buildPreparedCompatibility(input);
  const handle: CompatibilityInput = { ...input };
  preparedCompatibility.set(handle, prepared);
  return handle;
}

export function computeCompatibility(me: CompatibilityInput, them: CompatibilityInput): Compatibility {
  const my = buildPreparedCompatibility(me);
  const their = buildPreparedCompatibility(them);

  // 1. Rating agreement on shared titles, each score read against its rater's own average.
  let agreement = 0, shared = 0;
  const sharedLoves: number[] = [];
  const gaps: [number, number, number][] = [];
  for (const title of my.titles) {
    const other = their.byId.get(title.id);
    if (!other || title.score == null || other.score == null || title.score <= 0 || other.score <= 0) continue;
    shared++;
    const difference = Math.abs((title.score - my.stats.mean) - (other.score - their.stats.mean));
    agreement += Math.max(0, 1 - difference / 4);
    if (title.score - my.stats.mean > 0.6 * my.stats.spread && other.score - their.stats.mean > 0.6 * their.stats.spread) sharedLoves.push(title.id);
    gaps.push([title.id, title.score, other.score]);
  }
  // Few shared ratings say little: lean toward a neutral 0.5 until there are some.
  const ratings = shared ? { score: (agreement + 0.5 * 4) / (shared + 4), shared } : null;

  // 2. Archetype similarity: the shapes of the two Besto Types (what each watches and what each rates up), from the middle.
  let archetypes: { score: number } | null = null;
  if (my.type && their.type && my.type.confidence !== "none" && their.type.confidence !== "none") {
    let dot = 0, na = 0, nb = 0;
    for (const axis of AXES) {
      const ax = my.type.axes[axis] - 50, bx = their.type.axes[axis] - 50;
      const al = my.type.likes[axis] - 50, bl = their.type.likes[axis] - 50;
      dot += ax * bx + al * bl;
      na += ax * ax + al * al;
      nb += bx * bx + bl * bl;
    }
    const similarity = na === 0 || nb === 0 ? null : dot / Math.sqrt(na * nb);
    archetypes = { score: similarity == null ? 0.5 : (similarity + 1) / 2 };
  }

  // 3. Theme and genre preferences.
  const themeSimilarity = vectorCosine(my.themes, their.themes);
  // Raw cosine between two anime fans is rarely below 0.5 (everyone watches some action); stretch the useful range.
  const themes = themeSimilarity == null ? null : { score: clamp((themeSimilarity - 0.45) / 0.5, 0, 1) };

  // 4. Favourite titles and characters, with half credit for one's favourite the other rated highly.
  let favourites: { score: number; shared: number } | null = null;
  if ((my.favourites.length || my.characters.length) && (their.favourites.length || their.characters.length)) {
    let both = 0, soft = 0;
    for (const id of my.favourites) {
      if (their.favouriteSet.has(id)) both++;
      else if ((their.byId.get(id)?.score ?? 0) >= 8) soft++;
    }
    for (const id of their.favourites) {
      if (!my.favouriteSet.has(id) && (my.byId.get(id)?.score ?? 0) >= 8) soft++;
    }
    for (const id of my.characters) {
      if (their.characterSet.has(id)) both++;
    }
    const smaller = Math.max(1, Math.min(my.favourites.length + my.characters.length, their.favourites.length + their.characters.length));
    favourites = { score: clamp((both + 0.5 * soft) / Math.min(smaller, 6), 0, 1), shared: both };
  }

  const parts: [number, number][] = [];
  if (ratings) parts.push([COMPATIBILITY_WEIGHTS.ratings, ratings.score]);
  if (archetypes) parts.push([COMPATIBILITY_WEIGHTS.archetypes, archetypes.score]);
  if (themes) parts.push([COMPATIBILITY_WEIGHTS.themes, themes.score]);
  if (favourites) parts.push([COMPATIBILITY_WEIGHTS.favourites, favourites.score]);
  const weight = parts.reduce((total, [w]) => total + w, 0);
  const percent = weight > 0 ? Math.round(100 * parts.reduce((total, [w, s]) => total + w * s, 0) / weight) : 50;

  const theyIntroduce = my.type && their.type ? AXES.filter((axis) => their.type!.axes[axis] >= 65 && my.type!.axes[axis] <= 45).sort((a, b) => their.type!.axes[b] - their.type!.axes[a]) : [];
  const youIntroduce = my.type && their.type ? AXES.filter((axis) => my.type!.axes[axis] >= 65 && their.type!.axes[axis] <= 45).sort((a, b) => my.type!.axes[b] - my.type!.axes[a]) : [];
  const theirPicks = theyIntroduce.length ? their.titles
    .filter((title) => !my.byId.has(title.id) && title.score != null && title.score - their.stats.mean >= 0.5 * their.stats.spread)
    .map((title) => {
      const vector = titleVector(title);
      return { id: title.id, fit: theyIntroduce.reduce((total, axis) => total + vector[axis], 0) * (title.score ?? 0) };
    })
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

export type FeatureVector = { weights: Map<string, number>; norm: number };
const featureVectors = new WeakMap<TasteTitle, FeatureVector>();

/** Sparse genre/tag feature weights and Euclidean norm, cached per title instance for fast cosine similarity. */
function featureVector(title: TasteTitle): FeatureVector {
  const cached = featureVectors.get(title);
  if (cached) return cached;
  const weights = new Map<string, number>();
  for (const genre of title.genres ?? []) weights.set(`g:${genre}`, 0.6);
  for (const tag of title.tags ?? []) if (!tag.spoiler) weights.set(`t:${tag.name}`, tag.rank / 100);
  let normSq = 0;
  for (const weight of weights.values()) normSq += weight * weight;
  const vector = { weights, norm: Math.sqrt(normSq) };
  featureVectors.set(title, vector);
  return vector;
}

function vectorCosine(a: FeatureVector, b: FeatureVector): number | null {
  if (a.norm === 0 || b.norm === 0) return null;
  const [small, large] = a.weights.size <= b.weights.size ? [a.weights, b.weights] : [b.weights, a.weights];
  let dot = 0;
  for (const [key, weight] of small) {
    const other = large.get(key);
    if (other !== undefined) dot += weight * other;
  }
  return clamp(dot / (a.norm * b.norm), -1, 1);
}

/** Similarity between two titles from their genres and tags (0-1), with a bonus when AniList users recommend one for the other. */
export function titleSimilarity(a: TasteTitle, b: TasteTitle, recommended = 0): number {
  const similarity = vectorCosine(featureVector(a), featureVector(b)) ?? 0;
  return clamp(similarity + Math.min(0.3, recommended / 200), 0, 1);
}

type PreparedRatedTitle = {
  title: TasteTitle;
  features: FeatureVector;
  leftover: number;
};

type PreparedPredictor = {
  rated: TasteTitle[];
  entries: PreparedRatedTitle[];
  slope: number;
  intercept: number;
};

function preparePredictor(library: TasteTitle[], excludeId?: number): PreparedPredictor | null {
  const rated = library.filter((title) => (excludeId === undefined || title.id !== excludeId) && title.score != null && title.score > 0 && (title.community ?? 0) > 0);
  if (rated.length < PREDICTION_MIN_RATINGS) return null;
  let scoreSum = 0, communitySum = 0;
  for (const title of rated) {
    scoreSum += title.score!;
    communitySum += title.community!;
  }
  const meanScore = scoreSum / rated.length;
  const meanCommunity = communitySum / rated.length;
  let covariance = 0, variance = 0;
  for (const title of rated) {
    const diff = title.community! - meanCommunity;
    covariance += diff * (title.score! - meanScore);
    variance += diff * diff;
  }
  // Ridge toward a slope of 1: a member with few ratings is assumed to follow the community's ordering.
  const ridge = 4;
  const slope = clamp((covariance + ridge * 1) / (variance + ridge), 0.2, 2);
  const intercept = meanScore - slope * meanCommunity;
  const entries = rated.map((title) => ({
    title,
    features: featureVector(title),
    leftover: title.score! - (intercept + slope * title.community!),
  }));
  return { rated, entries, slope, intercept };
}

function predictPrepared(
  prepared: PreparedPredictor | null,
  target: TasteTitle,
  recommendations: Map<number, number> = new Map(),
  includeAnchors = true,
): Prediction | null {
  if (!prepared || !(target.community && target.community > 0)) return null;
  const targetFeatures = featureVector(target);
  if (targetFeatures.norm === 0 && recommendations.size === 0) return null;
  const neighbours: { title: TasteTitle; similarity: number; leftover: number }[] = [];
  for (const entry of prepared.entries) {
    if (entry.title.id === target.id) continue;
    const recommended = recommendations.get(entry.title.id) ?? 0;
    const raw = vectorCosine(targetFeatures, entry.features) ?? 0;
    const similarity = clamp(raw + Math.min(0.3, recommended / 200), 0, 1);
    if (similarity > 0.2) neighbours.push({ title: entry.title, similarity, leftover: entry.leftover });
  }
  if (neighbours.length < 5) return null;
  neighbours.sort((a, b) => b.similarity - a.similarity);
  if (neighbours.length > 30) neighbours.length = 30;
  let weight = 0, basis = 0, weightedLeftover = 0;
  for (const entry of neighbours) {
    weight += entry.similarity;
    if (entry.similarity > 0.35) basis++;
    weightedLeftover += entry.similarity * entry.leftover;
  }
  if (weight < 0.75 || basis < 5) return null;
  const lean = weightedLeftover / (weight + 1);
  const score = Math.round(clamp(prepared.intercept + prepared.slope * target.community + lean, 1, 10) * 4) / 4;
  return { score, basis, anchors: includeAnchors ? anchorsFor(score, prepared.rated, neighbours) : [] };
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
  return predictPrepared(preparePredictor(library, target.id), target, recommendations, true);
}

/** Predictions for many unrated titles at once (a watchlist), fitting the member's line only once. No anchors. */
export function predictScores(targets: readonly TasteTitle[], library: TasteTitle[]): Map<number, Prediction | null> {
  const prepared = preparePredictor(library);
  return new Map(targets.map((target) => [target.id, predictPrepared(prepared, target, new Map(), false)]));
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
  const listed = new Set<number>();
  const byId = new Map<number, TasteTitle>();
  for (const title of library) {
    byId.set(title.id, title);
    if (title.status != null || title.score != null) listed.add(title.id);
  }
  const stats = scoreStats(library);
  const predictor = preparePredictor(library);
  const emptyRecommendations = new Map<number, number>();
  const axisWeights = type && type.confidence !== "none"
    ? Object.fromEntries(AXES.map((axis) => [axis, ((type.likes[axis] - 50) + 0.4 * (type.axes[axis] - 50)) / 50])) as AxisVector
    : null;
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
    let bestPull = -Infinity;
    if (axisWeights) {
      // What they rate up predicts enjoyment; what they watch most is a lighter second signal.
      for (const axis of AXES) {
        const pull = vector[axis] * axisWeights[axis];
        fit += pull;
        if (bestAxis === null || pull > bestPull) {
          bestAxis = axis;
          bestPull = pull;
        }
      }
    }
    const prediction = predictPrepared(predictor, title, emptyRecommendations, false);
    const quality = (prediction?.score ?? title.community ?? 6.5) - 6.5;
    const score = 1.2 * Math.min(4, strength) + 1.0 * fit + 0.8 * quality + 0.1 * Math.log10(Math.max(10, title.popularity ?? 10));
    const reason: RankedRecommendation["reason"] = bestSource && 1.2 * Math.min(4, strength) >= fit
      ? { kind: "because", sourceId: bestSource.id }
      : bestAxis && fit > 0.2 ? { kind: "archetype", axis: bestAxis } : { kind: "popular" };
    ranked.push({ id: title.id, score, predicted: prediction?.score ?? null, reason, fitAxis: bestAxis && fit > 0.2 ? bestAxis : null });
  }
  return ranked.sort((a, b) => b.score - a.score).slice(0, limit);
}
