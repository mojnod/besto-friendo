import type { Anime } from "./anime";
import { kindOf } from "./media-words";
import { scoreScale, snapScore, type ScoreFormat } from "./score-format";

export type Candidate = { id: number; title: string; cover?: string | null; genres?: string[]; year?: number | null };
export type Tier = { score: number; titles: Anime[] };
export type Answer = { score: number; id: number; choice: "higher" | "lower" | "tie" | "skip" };

// Group once when the library changes. Scores from a previous format may
// collapse to the same mark on the member's current slider.
export function ratingTiers(library: Anime[], current: Candidate, manga: boolean, format: ScoreFormat): Tier[] {
  const groups = new Map<number, Anime[]>();
  for (const item of library) {
    if (item.id === current.id || kindOf(item) !== (manga ? "manga" : "anime")) continue;
    const score = snapScore(item.score, format);
    if (score == null) continue;
    const group = groups.get(score);
    if (group) group.push(item);
    else groups.set(score, [item]);
  }
  return Array.from(groups, ([score, titles]) => ({ score, titles: titles.sort((a, b) => a.title.localeCompare(b.title)) }))
    .sort((a, b) => b.score - a.score);
}

// Zenbu's four rows per side. Either side can borrow unused rows.
// Titles tied with the draft share its row and remain available to edit.
export function placementRows(tiers: Tier[], draft: number) {
  const above = tiers.filter(row => row.score > draft);
  const below = tiers.filter(row => row.score < draft);
  const current = tiers.find(row => row.score === draft) ?? { score: draft, titles: [] };
  return [...above.slice(-Math.max(4, 8 - below.length)), current, ...below.slice(0, Math.max(4, 8 - above.length))];
}

// Prefer comparable titles within a tier, without letting genre or year
// affect the score itself. Alphabetical order breaks remaining ties.
function similarity(item: Anime, current: Candidate) {
  const genres = current.genres ?? [];
  const shared = item.genres.filter(genre => genres.includes(genre)).length;
  const union = genres.length + item.genres.length - shared;
  const proximity = item.year && current.year ? 1 / (1 + Math.abs(item.year - current.year)) : 0;
  return (union ? shared / union : 0) + 0.05 * proximity;
}

export function smartPlacement(tiers: Tier[], current: Candidate, answers: Answer[], format: ScoreFormat) {
  const { min, max, step } = scoreScale(format);
  const skipped = new Set<number>();
  let lower = -Infinity, upper = Infinity;
  for (const { score, id, choice } of answers) {
    if (choice === "skip") skipped.add(id);
    if (choice === "higher") lower = Math.max(lower, score);
    if (choice === "lower") upper = Math.min(upper, score);
    if (choice === "tie") return { kind: "result", score } as const;
  }
  // Bisect distinct scores, not arbitrary title IDs within a large tie.
  const remaining = tiers.filter(tier => tier.score > lower && tier.score < upper && tier.titles.some(item => !skipped.has(item.id)));
  if (remaining.length) {
    const tier = remaining[Math.floor(remaining.length / 2)];
    const candidates = tier.titles.filter(item => !skipped.has(item.id));
    const pivot = candidates.reduce((best, item) => similarity(item, current) > similarity(best, current) ? item : best);
    return { kind: "compare", pivot, score: tier.score } as const;
  }
  const won = Number.isFinite(lower), lost = Number.isFinite(upper);
  if (!won && !lost) return { kind: "empty" } as const;
  // Adjacent marks have no representable midpoint. Ask instead of rounding
  // every close call up, especially on five-star and smiley scales.
  if (won && lost && upper - lower < step + 1e-6) return { kind: "adjacent", lower, upper } as const;
  const raw = won && lost ? (lower + upper) / 2 : won ? lower + step : upper - step;
  return { kind: "result", score: snapScore(Math.min(max, Math.max(min, raw)), format)! } as const;
}
