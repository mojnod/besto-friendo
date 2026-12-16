import { useEffect, useState } from "react";
import type { Anime } from "./anime";
import { gql } from "./anilist/client";
import { createKeyedCache } from "./keyed-cache";
import { kindOf } from "./media-words";
import { seriesKeyOf } from "./besto-type/engine";

/**
 * Series: a show's seasons (and a manga's parts) taken together. AniList rates every season on its own, so the
 * library and Besto Type can group them:
 *
 *   - which titles are one series comes from AniList's PREQUEL/SEQUEL relations, so "Attack on Titan Season 3
 *     Part 2" and "Shingeki no Kyojin: The Final Season" join up whatever their names. Titles whose relations are
 *     not on the phone yet fall back to matching names without "Season 2", "Part 3" and the like;
 *   - a series' overall rating is the average of the seasons the member rated; each season keeps its own rating
 *     on AniList, shown as the series' sub-ranking.
 *
 * Relations are asked for 50 titles at a time, at background priority (AniList allows a few dozen requests a
 * minute), and kept on the phone: a title's sequels rarely change, so each is asked about once a month.
 */
const SERIES_RELATIONS = new Set(["PREQUEL", "SEQUEL"]);
const RELATIONS_TTL_MS = 30 * 24 * 60 * 60_000;
const BATCH = 50;
/** Relations load slowly on purpose: a background read every few seconds, at most this many per run (1,000 titles). */
const BATCH_GAP_MS = 4_000;
const MAX_BATCHES_PER_RUN = 20;

type RelationRow = { id: number; relations?: { edges?: ({ relationType?: string | null; node?: { id: number; type?: string | null } | null } | null)[] | null } | null };
/** Media id → the ids AniList lists as its prequels and sequels of the same type (anime with anime). */
export type SeriesRelations = ReadonlyMap<number, readonly number[]>;

const relationsCache = typeof createKeyedCache === "function"
  ? createKeyedCache<Record<string, number[]>>({ name: "series-relations", version: 1, ttlMs: RELATIONS_TTL_MS, maxEntries: 1, persist: true })
  : null;
const KEY = "all";
let known: Map<number, number[]> | null = null;
let loading: Promise<Map<number, number[]>> | null = null;
const listeners = new Set<() => void>();

async function readKnown(): Promise<Map<number, number[]>> {
  if (known) return known;
  const saved = await relationsCache?.read(KEY).catch(() => null);
  known ??= new Map(Object.entries(saved?.value ?? {}).map(([id, ids]) => [Number(id), ids]));
  return known;
}

function persist(map: Map<number, number[]>) {
  // Keep the newest few thousand titles; a very old entry is simply asked about again.
  const entries = [...map.entries()].slice(-6000);
  relationsCache?.write(KEY, Object.fromEntries(entries.map(([id, ids]) => [String(id), ids])));
}

async function fetchRelations(ids: number[]): Promise<Map<number, number[]>> {
  const found = new Map<number, number[]>();
  const end = Math.min(ids.length, BATCH * MAX_BATCHES_PER_RUN);
  for (let start = 0; start < end; start += BATCH) {
    if (start > 0) await new Promise((resolve) => setTimeout(resolve, BATCH_GAP_MS));
    const batch = ids.slice(start, start + BATCH);
    let data: { Page: { media: RelationRow[] | null } | null };
    try {
      data = await gql<{ Page: { media: RelationRow[] | null } | null }>(
        `query ($ids: [Int]) { Page(perPage: ${BATCH}) { media(id_in: $ids) { id type relations { edges { relationType(version: 2) node { id type } } } } } }`,
        { ids: batch },
        { priority: "background", cacheTags: [], keep: false },
      );
    } catch (cause) {
      if (!found.size) throw cause;
      break; // keep the batches that arrived; the rest are asked about next run
    }
    for (const row of data.Page?.media ?? []) {
      const own = (row as RelationRow & { type?: string | null }).type;
      const linked = (row.relations?.edges ?? []).flatMap((edge) => edge?.node && SERIES_RELATIONS.has(edge.relationType ?? "") && (!own || edge.node.type === own) ? [edge.node.id] : []);
      found.set(row.id, linked);
    }
    // A title AniList did not return (removed) has no relations; remember that too.
    for (const id of batch) if (!found.has(id)) found.set(id, []);
  }
  return found;
}

/** Relations for these titles: those on the phone at once, the rest fetched in the background. */
export function loadSeriesRelations(ids: readonly number[]): Promise<SeriesRelations> {
  const run = (loading ?? Promise.resolve(null)).then(async () => {
    const map = await readKnown();
    const missing = [...new Set(ids)].filter((id) => !map.has(id));
    if (!missing.length) return map;
    // Save what arrived even when a later batch fails, so the next run starts where this one stopped.
    const fetched = await fetchRelations(missing);
    for (const [id, linked] of fetched) map.set(id, linked);
    persist(map);
    for (const listener of [...listeners]) listener();
    return map;
  });
  loading = run.catch(() => known ?? new Map());
  return run;
}

/** What is saved on the phone, read from disk once; never asks AniList. */
export async function readSavedSeriesRelations(): Promise<SeriesRelations> {
  return readKnown().catch(() => new Map());
}

/** What is already in memory, without waiting or asking AniList. */
export function peekSeriesRelations(): SeriesRelations {
  return known ?? new Map();
}

/** Relations for a library, loaded in the background; empty until they arrive. Redraws when more arrive. */
export function useSeriesRelations(ids: readonly number[], enabled = true): SeriesRelations {
  const [relations, setRelations] = useState<SeriesRelations>(() => peekSeriesRelations());
  const key = enabled ? [...ids].sort((a, b) => a - b).join(",") : "";
  useEffect(() => {
    if (!key) return;
    let active = true;
    const update = () => { if (active && known) setRelations(new Map(known)); };
    listeners.add(update);
    void loadSeriesRelations(key.split(",").map(Number)).then(update, () => undefined);
    return () => { active = false; listeners.delete(update); };
  }, [key]);
  return relations;
}

// --- grouping (pure) --------------------------------------------------------------------------------------------------

/**
 * Each title's series key. Titles join when AniList relates them as prequel/sequel (directly or through a season the
 * member has not listed) or, failing that, when their names match without season words. Same kind only.
 */
export function seriesKeys(titles: readonly Pick<Anime, "id" | "title" | "kind">[], relations: SeriesRelations = new Map()): Map<number, string> {
  const parent = new Map<number, number>();
  const find = (id: number): number => {
    let root = id;
    while (parent.has(root) && parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const union = (a: number, b: number) => {
    const left = find(a), right = find(b);
    if (left !== right) parent.set(Math.max(left, right), Math.min(left, right));
  };
  const byName = new Map<string, number>();
  for (const title of titles) {
    find(title.id);
    for (const linked of relations.get(title.id) ?? []) union(title.id, linked);
    // Names only for titles AniList has not told us about yet.
    if (relations.has(title.id)) continue;
    const name = seriesKeyOf({ id: title.id, title: title.title, kind: kindOf(title as Anime) });
    if (name.startsWith("id:")) continue;
    const first = byName.get(name);
    if (first == null) byName.set(name, title.id); else union(title.id, first);
  }
  return new Map(titles.map((title) => [title.id, `${kindOf(title as Anime)}:s${find(title.id)}`]));
}

export type SeriesGroup = {
  key: string;
  /** The season that stands for the series: the one being watched, else the earliest. Carries the overall rating. */
  lead: Anime;
  /** Every listed season, best rated first: the series' sub-ranking. */
  seasons: Anime[];
  /** Average of the rated seasons, one decimal; null when none is rated. */
  score: number | null;
};

const STATUS_RANK: Record<NonNullable<Anime["status"]>, number> = { watching: 0, completed: 1, on_hold: 2, dropped: 3, planned: 4 };

/** The overall rating of a series: the average of the seasons the member rated. */
export function seriesScore(seasons: readonly Pick<Anime, "score">[]): number | null {
  const scores = seasons.map((season) => season.score).filter((score): score is number => score != null && score > 0);
  return scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length * 10) / 10 : null;
}

/**
 * The library as series: one entry per series, in the order the first of its seasons appears in `titles` (so a
 * sort already applied holds). A lone title is a series of one.
 */
export function groupSeries(titles: readonly Anime[], keys: ReadonlyMap<number, string>): SeriesGroup[] {
  const groups = new Map<string, Anime[]>();
  for (const title of titles) {
    const key = keys.get(title.id) ?? `id:${title.id}`;
    const group = groups.get(key);
    if (group) group.push(title); else groups.set(key, [title]);
  }
  return [...groups].map(([key, seasons]) => {
    const byAiring = [...seasons].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.id - b.id);
    const lead = byAiring.find((season) => season.status === "watching") ?? byAiring[0];
    const status = seasons.map((season) => season.status).filter((value): value is NonNullable<Anime["status"]> => value != null)
      .sort((a, b) => STATUS_RANK[a] - STATUS_RANK[b])[0] ?? lead.status;
    const score = seriesScore(seasons);
    const ranked = [...seasons].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.year ?? 9999) - (b.year ?? 9999) || a.id - b.id);
    return { key, lead: seasons.length > 1 ? { ...lead, score, status } : lead, seasons: ranked, score };
  });
}
