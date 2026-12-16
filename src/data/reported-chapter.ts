import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import type { Anime } from "./anime";
import { gql } from "./anilist/client";

type ActivityPage = { activities: ({ userId?: number | null; progress?: string | null } | null)[] };
type Result = number | null;
const cache = new Map<number, { value: Result; expires: number }>();
const requests = new Map<number, Promise<Result>>();
const pending = new Map<number, (value: Result) => void>();

/** A sample of recent public logs, never a completion target or a limit on logging. */
export function highestChapter(page: ActivityPage): Result {
  // A single typo or repeated logs by the same reader should not set the estimate.
  const readers = new Map<number, number>();
  let highest = 0;
  for (const row of page.activities) {
    const match = /^(?:(\d+)\s*[-–]\s*)?(\d+)$/.exec(row?.progress?.trim() ?? "");
    if (!match || !row?.userId) continue;
    const end = Number(match[2]);
    if (!Number.isSafeInteger(end) || end < Number(match[1] ?? 0)) continue;
    const first = readers.get(end);
    if (first && first !== row.userId) highest = Math.max(highest, end);
    else readers.set(end, row.userId);
  }
  return highest || null;
}

// Coalesce tracker rows mounted together. Only keep the number, never the raw activity pages.
async function flush() {
  const rows = [...pending];
  pending.clear();
  for (let offset = 0; offset < rows.length; offset += 6) {
    const batch = rows.slice(offset, offset + 6);
    const fields = batch.map(([id], i) => `m${i}: Page(perPage: 50) {
      activities(mediaId: ${id}, sort: [ID_DESC]) { ... on ListActivity { userId progress } }
    }`);
    const pages = await gql<Record<string, ActivityPage | null>>(`query { ${fields.join("\n")} }`, {},
      { auth: false, priority: "background", keep: false }).catch(() => null);
    batch.forEach(([id, resolve], i) => {
      const page = pages?.[`m${i}`];
      const value = page?.activities ? highestChapter(page) : null;
      if (cache.size >= 500) cache.delete(cache.keys().next().value!);
      cache.set(id, { value, expires: Date.now() + (page ? 30 * 60_000 : 60_000) });
      requests.delete(id);
      resolve(value);
    });
  }
}

export function reportedChapter(id: number): Promise<Result> {
  if (!Number.isSafeInteger(id) || id <= 0) return Promise.resolve(null);
  const saved = cache.get(id);
  if (saved && saved.expires > Date.now()) return Promise.resolve(saved.value);
  const existing = requests.get(id);
  if (existing) return existing;
  const request = new Promise<Result>(resolve => {
    if (!pending.size) setTimeout(() => void flush(), 80);
    pending.set(id, resolve);
  });
  requests.set(id, request);
  return request;
}

/**
 * The latest chapter readers have logged for a manga still running, once Home or Library has looked it up, or null
 * when nothing is known. AniList has no chapter count for ongoing manga, so this estimate is what keeps the log
 * buttons from running past what is out.
 */
export function latestReportedChapter(anime: Pick<Anime, "id" | "kind" | "airing">): number | null {
  if (anime.kind !== "manga" || !anime.airing) return null;
  return cache.get(anime.id)?.value ?? null;
}

/** Logging chapter `watched + 1` would pass the latest chapter readers have logged. */
export function chapterNotOut(anime: Pick<Anime, "id" | "kind" | "airing">, watched: number) {
  const latest = latestReportedChapter(anime);
  return latest != null && watched >= latest;
}

export function useChapterNote(anime: Anime, active = true) {
  const id = active && anime.kind === "manga" && anime.airing ? anime.id : null;
  const [result, setResult] = useState<{ id: number; value: Result } | null>(null);
  useFocusEffect(useCallback(() => {
    if (!id) return;
    let current = true;
    void reportedChapter(id).then(value => { if (current) setResult({ id, value }); });
    return () => { current = false; };
  }, [id]));
  const chapter = id && result?.id === id ? result.value : null;
  return chapter && chapter > anime.watched ? `Ch ${chapter}` : null;
}
