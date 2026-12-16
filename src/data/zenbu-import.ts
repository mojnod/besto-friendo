import { gql, mutate } from "./anilist/client";
import { LIST_WRITE, type AniListStatus } from "./anilist/library";

export type FuzzyDateInput = { year: number; month: number; day: number };

export type ZenbuEntry = {
  malId: number;
  title: string;
  mediaType: "ANIME" | "MANGA";
  status: AniListStatus;
  score: number | null;
  /** AniList raw score (0-100), preserving 0.1 precision (e.g. 8.5 -> 85, 8.75 -> 88). */
  scoreRaw: number | null;
  progress: number | null;
  repeat: number | null;
  favorite: boolean;
  startedAt: FuzzyDateInput | null;
  completedAt: FuzzyDateInput | null;
};

export type ZenbuParseStats = {
  total: number;
  rated: number;
  decimalRated: number;
  favorites: number;
  animeCount: number;
  mangaCount: number;
};

export type ZenbuParseResult = {
  entries: ZenbuEntry[];
  stats: ZenbuParseStats;
  skippedRows: number;
};

export type ZenbuImportProgress = {
  phase: "resolving" | "importing" | "favourites" | "done";
  done: number;
  total: number;
  imported: number;
  skipped: number;
  unmatched: number;
  failed: number;
};

export type ZenbuImportResult = {
  imported: number;
  skipped: number;
  favouritesAdded: number;
  unmatched: ZenbuEntry[];
  failed: ZenbuEntry[];
  cancelled: boolean;
};

const STATUS_MAP: Record<string, AniListStatus> = {
  completed: "COMPLETED",
  watching: "CURRENT",
  reading: "CURRENT",
  current: "CURRENT",
  planned: "PLANNING",
  plan_to_watch: "PLANNING",
  plan_to_read: "PLANNING",
  planning: "PLANNING",
  on_hold: "PAUSED",
  paused: "PAUSED",
  dropped: "DROPPED",
  rewatching: "REPEATING",
  rereading: "REPEATING",
  repeating: "REPEATING",
};

const MANGA_TYPE = /^(manga|light\s*novel|novel|one-?shot|doujinshi|manhwa|manhua)$/i;

/** RFC-4180 CSV parser supporting UTF-8 BOM, CRLF/LF, quoted fields, and escaped quotes. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (text[i + 1] === "\"") { cell += "\""; i++; }
        else inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === "\"") {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

export function parseFuzzyIsoDate(raw: string | undefined): FuzzyDateInput | null {
  if (!raw) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** Parses a Zenbu CSV export into AniList-ready entries while keeping decimal ratings as `scoreRaw` (0-100). */
export function parseZenbuCsv(csv: string): ZenbuParseResult {
  const rows = parseCsv(csv);
  if (rows.length < 2) {
    return { entries: [], stats: { total: 0, rated: 0, decimalRated: 0, favorites: 0, animeCount: 0, mangaCount: 0 }, skippedRows: 0 };
  }
  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const col = (name: string) => headers.indexOf(name);
  const malIdx = col("mal_id");
  if (malIdx < 0) {
    throw new Error("Missing \"mal_id\" column. Export your list from Zenbu as CSV and try again.");
  }
  const titleIdx = col("title");
  const englishIdx = col("title_english");
  const typeIdx = col("type");
  const statusIdx = col("status");
  const scoreIdx = col("score");
  const watchedIdx = col("watched_episodes") >= 0 ? col("watched_episodes") : col("read_chapters");
  const favIdx = col("favorite");
  const startedIdx = col("started_at");
  const completedIdx = col("completed_at");
  const rewatchIdx = col("completed_rewatches");

  const byKey = new Map<string, ZenbuEntry>();
  let skippedRows = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const malId = Number(row[malIdx]?.trim());
    if (!Number.isInteger(malId) || malId <= 0) { skippedRows++; continue; }
    const rawType = (row[typeIdx] ?? "").trim();
    const mediaType: "ANIME" | "MANGA" = MANGA_TYPE.test(rawType) ? "MANGA" : "ANIME";
    const rawStatus = (row[statusIdx] ?? "").trim().toLowerCase();
    const status: AniListStatus = STATUS_MAP[rawStatus] ?? "PLANNING";
    const rawScore = (row[scoreIdx] ?? "").trim();
    const parsedScore = rawScore === "" ? NaN : Number(rawScore);
    const score = Number.isFinite(parsedScore) && parsedScore > 0 ? Math.min(10, parsedScore) : null;
    const scoreRaw = score != null ? Math.max(1, Math.min(100, Math.round(score * 10))) : null;
    const rawProgress = (row[watchedIdx] ?? "").trim();
    const parsedProgress = rawProgress === "" ? NaN : Number(rawProgress);
    const progress = Number.isInteger(parsedProgress) && parsedProgress >= 0 ? parsedProgress : null;
    const rawRepeat = (row[rewatchIdx] ?? "").trim();
    const parsedRepeat = rawRepeat === "" ? NaN : Number(rawRepeat);
    const repeat = Number.isInteger(parsedRepeat) && parsedRepeat > 0 ? parsedRepeat : null;
    const favorite = (row[favIdx] ?? "").trim().toLowerCase() === "true";
    const title = (row[englishIdx] ?? "").trim() || (row[titleIdx] ?? "").trim() || `MAL #${malId}`;
    const startedAt = parseFuzzyIsoDate(row[startedIdx]);
    const completedAt = parseFuzzyIsoDate(row[completedIdx]);

    byKey.set(`${mediaType}:${malId}`, {
      malId, title, mediaType, status, score, scoreRaw, progress, repeat, favorite, startedAt, completedAt,
    });
  }

  const entries = [...byKey.values()];
  let rated = 0;
  let decimalRated = 0;
  let favorites = 0;
  let animeCount = 0;
  let mangaCount = 0;
  for (const entry of entries) {
    if (entry.score != null) {
      rated++;
      if (!Number.isInteger(entry.score)) decimalRated++;
    }
    if (entry.favorite) favorites++;
    if (entry.mediaType === "MANGA") mangaCount++;
    else animeCount++;
  }
  return { entries, stats: { total: entries.length, rated, decimalRated, favorites, animeCount, mangaCount }, skippedRows };
}

const RESOLVE_BATCH = 50;
const WRITE_BATCH = 8;
const WRITE_GAP_MS = 2_200;

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

function formatFuzzyArg(date: FuzzyDateInput): string {
  return `{ year: ${date.year}, month: ${date.month}, day: ${date.day} }`;
}

function saveMutationField(alias: string, mediaId: number, entry: ZenbuEntry): string {
  const args = [`mediaId: ${mediaId}`, `status: ${entry.status}`];
  if (entry.scoreRaw != null) args.push(`scoreRaw: ${entry.scoreRaw}`);
  if (entry.progress != null && (entry.progress > 0 || entry.status !== "COMPLETED")) args.push(`progress: ${entry.progress}`);
  if (entry.repeat != null && entry.repeat > 0) args.push(`repeat: ${entry.repeat}`);
  if (entry.startedAt) args.push(`startedAt: ${formatFuzzyArg(entry.startedAt)}`);
  if (entry.completedAt) args.push(`completedAt: ${formatFuzzyArg(entry.completedAt)}`);
  return `${alias}: SaveMediaListEntry(${args.join(", ")}) { id }`;
}

export type ZenbuImportDeps = {
  resolveMalIds: (malIds: number[], mediaType: "ANIME" | "MANGA", signal?: AbortSignal) => Promise<Map<number, number>>;
  saveBatch: (items: { mediaId: number; entry: ZenbuEntry }[], signal?: AbortSignal) => Promise<void>;
  toggleFavourites: (items: { mediaId: number; mediaType: "ANIME" | "MANGA" }[], signal?: AbortSignal) => Promise<void>;
  wait: (ms: number, signal?: AbortSignal) => Promise<void>;
};

const liveDeps: ZenbuImportDeps = {
  async resolveMalIds(malIds, mediaType, signal) {
    const map = new Map<number, number>();
    for (let i = 0; i < malIds.length; i += RESOLVE_BATCH) {
      if (signal?.aborted) break;
      const chunk = malIds.slice(i, i + RESOLVE_BATCH);
      const data = await gql<{ Page: { media: ({ id: number; idMal: number | null } | null)[] | null } }>(
        `query ($ids: [Int], $type: MediaType) { Page(page: 1, perPage: ${RESOLVE_BATCH}) { media(idMal_in: $ids, type: $type) { id idMal } } }`,
        { ids: chunk, type: mediaType },
        { signal, auth: false, cacheMs: 0 },
      );
      for (const row of data.Page?.media ?? []) {
        if (row?.id && row.idMal) map.set(row.idMal, row.id);
      }
    }
    return map;
  },
  async saveBatch(items, signal) {
    if (!items.length) return;
    const fields = items.map((item, index) => saveMutationField(`e${index}`, item.mediaId, item.entry));
    await mutate(`mutation { ${fields.join(" ")} }`, {}, { signal, invalidate: LIST_WRITE });
  },
  async toggleFavourites(items, signal) {
    if (!items.length) return;
    const fields = items.map((item, index) => {
      const arg = item.mediaType === "MANGA" ? `mangaId: ${item.mediaId}` : `animeId: ${item.mediaId}`;
      return `f${index}: ToggleFavourite(${arg}) { anime { pageInfo { total } } }`;
    });
    await mutate(`mutation { ${fields.join(" ")} }`, {}, { signal, invalidate: LIST_WRITE });
  },
  wait: sleep,
};

/**
 * Imports parsed Zenbu entries into the signed-in AniList account using batched GraphQL mutations,
 * preserving decimal ratings (`scoreRaw` 0-100), dates, progress, rewatches, and optional favourites.
 */
export async function importZenbuEntries({
  entries,
  overwriteExisting = true,
  importFavorites = true,
  existingMediaIds = new Set<number>(),
  existingFavouriteIds = new Set<number>(),
  onProgress,
  signal,
  deps = liveDeps,
}: {
  entries: ZenbuEntry[];
  overwriteExisting?: boolean;
  importFavorites?: boolean;
  existingMediaIds?: ReadonlySet<number>;
  existingFavouriteIds?: ReadonlySet<number>;
  onProgress?: (progress: ZenbuImportProgress) => void;
  signal?: AbortSignal;
  deps?: ZenbuImportDeps;
}): Promise<ZenbuImportResult> {
  const animeIds = entries.filter((entry) => entry.mediaType === "ANIME").map((entry) => entry.malId);
  const mangaIds = entries.filter((entry) => entry.mediaType === "MANGA").map((entry) => entry.malId);
  onProgress?.({ phase: "resolving", done: 0, total: entries.length, imported: 0, skipped: 0, unmatched: 0, failed: 0 });

  const [animeMap, mangaMap] = await Promise.all([
    animeIds.length ? deps.resolveMalIds(animeIds, "ANIME", signal) : Promise.resolve(new Map<number, number>()),
    mangaIds.length ? deps.resolveMalIds(mangaIds, "MANGA", signal) : Promise.resolve(new Map<number, number>()),
  ]);

  if (signal?.aborted) {
    return { imported: 0, skipped: 0, favouritesAdded: 0, unmatched: [], failed: [], cancelled: true };
  }

  const matched: { mediaId: number; entry: ZenbuEntry }[] = [];
  const unmatched: ZenbuEntry[] = [];
  let skipped = 0;

  for (const entry of entries) {
    const mediaId = (entry.mediaType === "MANGA" ? mangaMap : animeMap).get(entry.malId);
    if (!mediaId) { unmatched.push(entry); continue; }
    if (!overwriteExisting && existingMediaIds.has(mediaId)) { skipped++; continue; }
    matched.push({ mediaId, entry });
  }

  let imported = 0;
  const failed: ZenbuEntry[] = [];
  const toFavourite: { mediaId: number; mediaType: "ANIME" | "MANGA" }[] = [];

  for (let start = 0; start < matched.length; start += WRITE_BATCH) {
    if (signal?.aborted) break;
    if (start > 0) await deps.wait(WRITE_GAP_MS, signal);
    if (signal?.aborted) break;
    const batch = matched.slice(start, start + WRITE_BATCH);
    try {
      await deps.saveBatch(batch, signal);
      imported += batch.length;
      for (const item of batch) {
        if (importFavorites && item.entry.favorite && !existingFavouriteIds.has(item.mediaId)) {
          toFavourite.push({ mediaId: item.mediaId, mediaType: item.entry.mediaType });
        }
      }
    } catch (cause) {
      if (signal?.aborted) break;
      // Offline or still rate-limited after the client's retry: eight single writes would only make it worse.
      const status = (cause as { status?: unknown } | null)?.status;
      const rateLimited = status === 0 || status === 429;
      if (rateLimited) failed.push(...batch.map((item) => item.entry));
      // Otherwise fall back to single writes so one rejected title does not fail the rest of the batch.
      for (const item of rateLimited ? [] : batch) {
        if (signal?.aborted) break;
        try {
          await deps.saveBatch([item], signal);
          imported++;
          if (importFavorites && item.entry.favorite && !existingFavouriteIds.has(item.mediaId)) {
            toFavourite.push({ mediaId: item.mediaId, mediaType: item.entry.mediaType });
          }
        } catch {
          if (signal?.aborted) break;
          failed.push(item.entry);
        }
      }
    }
    onProgress?.({
      phase: "importing",
      done: Math.min(matched.length, start + batch.length),
      total: matched.length,
      imported,
      skipped,
      unmatched: unmatched.length,
      failed: failed.length,
    });
  }

  let favouritesAdded = 0;
  if (importFavorites && toFavourite.length > 0 && !signal?.aborted) {
    for (let start = 0; start < toFavourite.length; start += WRITE_BATCH) {
      if (signal?.aborted) break;
      await deps.wait(WRITE_GAP_MS, signal);
      if (signal?.aborted) break;
      const batch = toFavourite.slice(start, start + WRITE_BATCH);
      try {
        await deps.toggleFavourites(batch, signal);
        favouritesAdded += batch.length;
      } catch {
        if (signal?.aborted) break;
      }
      onProgress?.({
        phase: "favourites",
        done: Math.min(toFavourite.length, start + batch.length),
        total: toFavourite.length,
        imported,
        skipped,
        unmatched: unmatched.length,
        failed: failed.length,
      });
    }
  }

  onProgress?.({
    phase: "done",
    done: matched.length,
    total: matched.length,
    imported,
    skipped,
    unmatched: unmatched.length,
    failed: failed.length,
  });

  return { imported, skipped, favouritesAdded, unmatched, failed, cancelled: Boolean(signal?.aborted) };
}
