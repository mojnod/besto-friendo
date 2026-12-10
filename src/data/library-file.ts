import { Directory, File, Paths } from "expo-file-system";
import { writeAsStringAsync, makeDirectoryAsync, deleteAsync } from "expo-file-system/legacy";
import { encodeCacheRows } from "./cache-json";

/**
 * The saved copy of a member's library, as one file per member in a folder of the app's cache folder. AsyncStorage is the
 * wrong place for it: Android's store is one database of about 6 MB shared with the sign-in session, and a single value
 * over about 1.5 MB cannot be read back, so a big library was silently not saved at all. A file has neither limit, and the
 * system may delete the cache folder when storage runs low, which is fine for something that is downloaded again.
 *
 * This holds member data, so sign-out deletes the whole folder (`removeLibraryFiles`). Writes are held back briefly and
 * merged: a run of quick ratings writes the library once, not once per rating.
 */
const FOLDER = "besto-library";
const LAYOUT = 1;
export const WRITE_DELAY_MS = 400;

const folder = () => new Directory(Paths.cache, FOLDER);
// Member ids are UUIDs; anything else is made safe rather than trusted as a file name.
const fileFor = (userId: string) => new File(folder(), `${userId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`);

export function encodeLibrary(rows: readonly unknown[]): string {
  return JSON.stringify({ v: LAYOUT, count: rows.length, rows });
}

export type LibrarySnapshot = { rows: unknown[]; syncedAt: number; metas?: Record<string, unknown> };

function decodeLibrarySnapshot(text: string): LibrarySnapshot | null {
  try {
    const saved = JSON.parse(text) as { v?: number; count?: number; rows?: unknown; meta?: { syncedAt?: number; metas?: unknown } };
    if (!saved || saved.v !== LAYOUT || !Array.isArray(saved.rows) || saved.rows.length !== saved.count) return null;
    const syncedAt = saved.meta?.syncedAt;
    const rawMetas = saved.meta?.metas;
    const metas = rawMetas && typeof rawMetas === "object" && !Array.isArray(rawMetas) ? rawMetas as Record<string, unknown> : undefined;
    return {
      rows: saved.rows,
      syncedAt: typeof syncedAt === "number" && Number.isFinite(syncedAt) ? syncedAt : 0,
      ...(metas ? { metas } : {}),
    };
  } catch {
    return null;
  }
}

/** The rows in a file's text, or null when it is not a whole library of this layout. */
export function decodeLibrary(text: string): unknown[] | null {
  return decodeLibrarySnapshot(text)?.rows ?? null;
}

/** The library last saved for the member, or null when there is none or it does not read back whole. */
export function readLibrarySnapshot(userId: string): Promise<LibrarySnapshot | null> {
  const serial = generation;
  const result = work.then(async () => {
    if (serial !== generation) return null;
    const file = fileFor(userId);
    const text = file.exists ? await file.text() : null;
    return serial === generation && text != null ? decodeLibrarySnapshot(text) : null;
  }).catch(() => null);
  work = result.then(() => undefined);
  return result;
}

export async function readLibraryFile(userId: string): Promise<unknown[] | null> {
  return (await readLibrarySnapshot(userId))?.rows ?? null;
}

const pending = new Map<string, { rows: readonly unknown[]; syncedAt: number; metas?: Record<string, unknown>; saved?: () => void }>();
let timer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
// Deletion joins this queue, after any native write already in flight and before new saves.
let work: Promise<void> = Promise.resolve();

function flush() {
  timer = null;
  const serial = generation;
  const batch = [...pending];
  pending.clear();
  work = work.then(async () => {
    for (const [userId, { rows, syncedAt, metas, saved }] of batch) {
      if (serial !== generation) return;
      try {
        const meta = { syncedAt, ...(metas ? { metas } : {}) };
        // encodeCacheRows serializes `meta` directly via JSON.stringify.
        const text = await encodeCacheRows(rows, LAYOUT, () => serial === generation, meta as unknown as Record<string, number>);
        if (text == null) return;
        await makeDirectoryAsync(folder().uri, { intermediates: true });
        if (serial !== generation) return;
        await writeAsStringAsync(fileFor(userId).uri, text);
        if (serial === generation) saved?.();
      } catch { /* A failed cache save never breaks the screen or later saves. */ }
    }
  }).catch(() => undefined);
}

/** Coalesce rapid saves, then serialize and write without blocking a gesture on disk I/O. */
export function saveLibraryFile(userId: string, rows: readonly unknown[], saved?: () => void, syncedAt = 0, metas?: Record<string, unknown>) {
  pending.set(userId, { rows, syncedAt, metas, saved });
  if (!timer) timer = setTimeout(flush, WRITE_DELAY_MS);
}

/** Invalidate queued serialization immediately; delete after in-flight I/O, before any new account writes. */
export function removeLibraryFiles(): Promise<void> {
  generation++;
  pending.clear();
  if (timer) { clearTimeout(timer); timer = null; }
  work = work.then(async () => {
    try { await deleteAsync(folder().uri, { idempotent: true }); }
    catch { /* The OS may already have removed the cache. */ }
  });
  return work;
}
