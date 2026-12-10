import { readDeviceCache, removeDeviceCache } from "./device-cache";
import { readCatalogFile, removeOldCatalogFile, writeCatalogFile, writeCatalogMeta } from "./catalog-file";

/**
 * The show catalog (about 3,300 titles, about 2 MB) is downloaded once and shared: by Home, Discover, Search,
 * Notifications and the app shell. It is kept in memory and saved as a file in the app's cache folder (catalog-file.ts),
 * not in AsyncStorage, which is a small store shared with the sign-in session. A launch paints from the last copy
 * instead of waiting for the download, and a stale copy is refreshed behind whoever asked.
 *
 *   - under an hour old in memory: returned as it is;
 *   - older, or only on the device (up to a week old): returned at once, and refreshed in the background;
 *   - nothing usable: wait for the download, then save it.
 *
 * Every caller that arrives while a download runs joins it. One caller giving up (leaving a screen) does not
 * stop it for the others.
 *
 * A refresh is conditional: it sends the ETag of the copy it holds, and when the server answers "not modified" the
 * rows are kept and only their age is renewed (a tiny file write, not 2 MB). A server that sends no ETag, or ignores
 * the request for one, is simply downloaded in full as before.
 */
export const CATALOG_FRESH_MS = 24 * 60 * 60_000;
export const CATALOG_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** After a failed refresh the network is left alone this long, so an offline phone is not asked on every call. */
export const CATALOG_RETRY_MS = 60_000;

// Until the file store, the catalog was saved in AsyncStorage as several parts under these keys. They are removed
// once the file has been written, so that 2 MB is given back to the store the sign-in session lives in.
const LEGACY_META_KEY = "catalog:v1:meta";
const legacyPartKey = (index: number) => `catalog:v1:${index}`;
let legacyRemoved = false;

let held: { rows: unknown[]; at: number; etag: string | null } | null = null;
let refreshing: Promise<void> | null = null;
let restoring: Promise<void> | null = null;
let failedAt = 0;

/** The memory copy when available, otherwise the catalog saved on this device. Never starts a download. */
export function readSavedCatalog(): Promise<{ rows: unknown[]; at: number; etag: string | null } | null> {
  return held ? Promise.resolve(held) : readCatalogFile();
}

/** Remove the parts the catalog used to be saved in. Best effort, once per launch. */
export async function removeLegacyCatalog() {
  if (legacyRemoved) return;
  legacyRemoved = true;
  removeOldCatalogFile();
  const meta = await readDeviceCache<{ parts?: number }>(LEGACY_META_KEY);
  if (!meta) return;
  for (let index = 0; index < (Number.isInteger(meta.parts) ? meta.parts! : 0); index++) removeDeviceCache(legacyPartKey(index));
  removeDeviceCache(LEGACY_META_KEY);
}

/** Save the catalog on the device, and once it is safely there, give back the space the old copies used. */
export function saveCatalog(rows: readonly unknown[], at: number, etag: string | null = null) {
  void writeCatalogFile(rows, at, etag).then((saved) => { if (saved) void removeLegacyCatalog().catch(() => undefined); });
}

/** The server confirmed the held rows are current: keep them, renew their age. */
export function renewCatalog(rows: readonly unknown[], at: number, etag: string | null) {
  void writeCatalogMeta(at, etag, rows.length);
}

function abortError() {
  const error = new Error("The catalog request was cancelled.");
  error.name = "AbortError";
  return error;
}

function waitFor<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** What a download answers: the rows and their ETag, or that the copy held is still current. A plain array of rows also works. */
export type CatalogDownload<T> = T[] | { rows: T[]; etag: string | null } | "not-modified";

/** The catalog, from memory, the device or `download`, as described above. `download` is told the ETag of the copy held, if any. `now` is for tests. */
export async function sharedCatalog<T>(download: (known: { etag: string | null } | null) => Promise<CatalogDownload<T>>, signal?: AbortSignal, now: () => number = Date.now, force = false): Promise<T[]> {
  const isFresh = () => held !== null && now() - held.at < CATALOG_FRESH_MS;
  if (isFresh() && !force) return held!.rows as T[];

  const refresh = () => {
    if (!refreshing) {
      const known = held && held.etag ? { etag: held.etag } : null;
      refreshing = download(known).then((answer) => {
        failedAt = 0;
        if (answer === "not-modified") {
          if (!held) throw new Error("The catalog server said not modified, but there is no copy held.");
          held = { rows: held.rows, at: now(), etag: held.etag };
          renewCatalog(held.rows, held.at, held.etag);
          return;
        }
        const rows = Array.isArray(answer) ? answer : answer.rows;
        const etag = Array.isArray(answer) ? null : answer.etag;
        held = { rows, at: now(), etag };
        saveCatalog(rows, held.at, etag);
      }).catch((cause) => { failedAt = now(); throw cause; }).finally(() => { refreshing = null; });
    }
    return refreshing;
  };

  if (!held) {
    // One read of the device however many callers ask at once.
    if (!restoring) restoring = readSavedCatalog().then((saved) => { if (saved && !held && now() - saved.at < CATALOG_MAX_AGE_MS) held = saved; }).catch(() => undefined).finally(() => { restoring = null; });
    await restoring;
  }
  if (held) {
    // A copy older than an hour is still shown at once; the newer one replaces it for the next caller.
    if (force) await waitFor(refresh(), signal);
    else if (!isFresh() && !refreshing && (failedAt === 0 || now() - failedAt >= CATALOG_RETRY_MS)) void refresh().catch(() => undefined);
    return held.rows as T[];
  }
  await waitFor(refresh(), signal);
  return held!.rows as T[];
}

/** For tests: forget the catalog held in memory. */
export function resetCatalogMemory() {
  held = null; refreshing = null; restoring = null; failedAt = 0; legacyRemoved = false;
}
