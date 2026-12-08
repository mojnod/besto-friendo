import { File, Paths } from "expo-file-system";
import { writeAsStringAsync, deleteAsync } from "expo-file-system/legacy";
import { encodeCacheRows } from "./cache-json";

/**
 * The saved copy of the show catalog, as files in the app's cache folder. AsyncStorage is the wrong place for it: the
 * catalog is about 2 MB and AsyncStorage on Android is one database of about 6 MB shared by everything the app keeps,
 * including the sign-in session, so a full store could stop the session being saved. A file has no such limit, and the
 * system may delete the cache folder when storage runs low, which is fine for something that can be downloaded again.
 *
 * There are two files. The rows file holds the rows and how many there are; it is rewritten only when the catalog
 * itself changed. The meta file holds when the catalog was last confirmed by the server, its ETag and the row count; it
 * is tiny, so "the server says it has not changed" costs a few bytes of writing, not 2 MB. The meta is written last, and
 * a pair that does not agree on the row count, or either of which does not read back whole, is ignored, never shown half.
 */
const ROWS_FILE = "besto-catalog-v1.json";
const META_FILE = "besto-catalog-v1.meta.json";
// The one-file layout this replaced; removed once the new files are written.
const OLD_FILE = "catalog-v2.json";
const LAYOUT = 3;

export type SavedCatalog = { rows: unknown[]; at: number; etag: string | null };

export function encodeRows(rows: readonly unknown[]): string {
  return JSON.stringify({ v: LAYOUT, count: rows.length, rows });
}

export function encodeMeta(at: number, etag: string | null, count: number): string {
  return JSON.stringify({ v: LAYOUT, at, etag, count });
}

/** The catalog in the two files' text, or null when they are not a whole catalog of this layout that agree with each other. */
export function decodeCatalog(rowsText: string, metaText: string): SavedCatalog | null {
  try {
    const saved = JSON.parse(rowsText) as { v?: number; count?: number; rows?: unknown };
    const meta = JSON.parse(metaText) as { v?: number; at?: number; etag?: unknown; count?: number };
    if (!saved || !meta || saved.v !== LAYOUT || meta.v !== LAYOUT) return null;
    if (!Array.isArray(saved.rows) || typeof meta.at !== "number") return null;
    if (saved.rows.length !== saved.count || meta.count !== saved.count) return null;
    return { rows: saved.rows, at: meta.at, etag: typeof meta.etag === "string" ? meta.etag : null };
  } catch {
    return null;
  }
}

const fileNamed = (name: string) => new File(Paths.cache, name);

// Keep row/meta writes and reads in order. An asynchronous read must never observe a pair mid-write.
let work: Promise<unknown> = Promise.resolve();
function enqueue(task: () => Promise<boolean>): Promise<boolean> {
  const result = work.then(task).catch(() => false);
  work = result;
  return result;
}

/** The catalog last saved on this device, or null when there is none or it does not read back whole. */
export function readCatalogFile(): Promise<SavedCatalog | null> {
  const result = work.then(async () => {
    try {
      const rows = fileNamed(ROWS_FILE), meta = fileNamed(META_FILE);
      if (!rows.exists || !meta.exists) return null;
      const [rowsText, metaText] = await Promise.all([rows.text(), meta.text()]);
      return decodeCatalog(rowsText, metaText);
    } catch { return null; }
  });
  work = result;
  return result;
}

/** Save the catalog: the rows, then the meta that makes them count. Returns whether it was saved. */
export function writeCatalogFile(rows: readonly unknown[], at: number, etag: string | null = null): Promise<boolean> {
  return enqueue(async () => {
    const text = await encodeCacheRows(rows, LAYOUT);
    if (text == null) return false;
    await writeAsStringAsync(fileNamed(ROWS_FILE).uri, text);
    await writeAsStringAsync(fileNamed(META_FILE).uri, encodeMeta(at, etag, rows.length));
    return true;
  });
}

/** The server confirmed the saved rows are still current: only the meta is rewritten. */
export function writeCatalogMeta(at: number, etag: string | null, count: number): Promise<boolean> {
  return enqueue(async () => {
    await writeAsStringAsync(fileNamed(META_FILE).uri, encodeMeta(at, etag, count));
    return true;
  });
}

/** Remove the single file this layout replaced. Best effort, off the JS thread. */
export async function removeOldCatalogFile() {
  try { await deleteAsync(fileNamed(OLD_FILE).uri, { idempotent: true }); }
  catch { /* Only wasted cache space. */ }
}
