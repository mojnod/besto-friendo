import { useSyncExternalStore } from "react";
import { readDeviceCache, removeDeviceCache, writeDeviceCache } from "./device-cache";

/**
 * One cache for data that is looked up by a key (a member, a conversation, a feed), so each screen's cache does not
 * hand-roll its own rules. Every cache made here has:
 *
 *   TTL        an entry counts as fresh for `ttlMs`; an older one is still returned, to show at once, and refreshed.
 *   LRU        at most `maxEntries` are kept in memory and on the device; the least recently used goes first.
 *   Versions   a saved copy written by another `version` of the app's data shape is dropped, never read.
 *   Sharing    asking for the same key twice while it loads makes one request. A caller that gives up (`signal`) stops
 *              waiting; the request finishes for the others and is kept.
 *   Marking    `invalidate` and `invalidateAll` make entries stale without removing them, so the old data still fills
 *              the screen while the new data loads. An entry counts as of when its request STARTED, so a change made
 *              while it was loading still marks it stale.
 *   Observing  `subscribe` and `useEntry` tell a screen when an entry changes, so one write updates every screen
 *              showing it (the way a StateFlow does).
 *   Back-off   after a failed refresh the network is left alone for `retryMs`.
 *
 * Saved copies live under `besto:cache:v1:` (device-cache.ts), so signing out clears them with the rest. An index of
 * the saved keys is kept so the LRU limit also holds across restarts.
 */
export type CacheEntry<V> = { value: V; at: number };

export type KeyedCacheOptions<V> = {
  /** Prefix of the saved keys ("feed" saves under "feed:<key>"). */
  name: string;
  /** Bump when the shape of V changes; saved copies of any other version are dropped. */
  version: number;
  ttlMs: number;
  maxEntries: number;
  /** Save entries on the device. Values are saved as JSON unless `serialize` and `deserialize` are given (for Maps and the like). */
  persist?: boolean | { serialize: (value: V) => unknown; deserialize: (saved: unknown) => V | null };
  /** Keep the saved copies encrypted on the device (device-cache.ts), for private things such as direct messages. */
  sealed?: boolean;
  /** How long to leave the network alone after a failed refresh. Default one minute. */
  retryMs?: number;
  /** For tests. */
  now?: () => number;
};

type Saved = { v: number; at: number; value: unknown };

export function abortError(message = "The request was cancelled."): Error {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}
export const isAbort = (cause: unknown) => cause instanceof Error && cause.name === "AbortError";

function waitFor<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export function createKeyedCache<V>(options: KeyedCacheOptions<V>) {
  const { name, version, ttlMs, maxEntries } = options;
  const deviceOptions = { sealed: options.sealed === true };
  const now = options.now ?? Date.now;
  const retryMs = options.retryMs ?? 60_000;
  const codec = typeof options.persist === "object" ? options.persist : options.persist ? { serialize: (value: V) => value as unknown, deserialize: (saved: unknown) => saved as V } : null;

  // Insertion order is recency order: the first key is the least recently used.
  const held = new Map<string, CacheEntry<V>>();
  const running = new Map<string, Promise<V>>();
  const failedAt = new Map<string, number>();
  const listeners = new Set<(key: string) => void>();
  let savedKeys: string[] | null = null;
  // Updates to the saved index run one after another, so writes made together cannot overwrite each other's.
  let indexWork: Promise<void> = Promise.resolve();
  let invalidatedAt = 0;
  let generation = 0;

  const storageKey = (key: string) => `${name}:${key}`;
  const indexKey = `${name}:__index`;
  const emit = (key: string) => { for (const listener of [...listeners]) listener(key); };

  function touch(key: string, entry: CacheEntry<V>) {
    held.delete(key);
    held.set(key, entry);
    while (held.size > maxEntries) {
      const oldest = held.keys().next().value as string;
      held.delete(oldest);
    }
  }

  async function readIndex(): Promise<string[]> {
    if (savedKeys) return savedKeys;
    const serial = generation;
    const stored = await readDeviceCache<string[]>(indexKey);
    if (serial !== generation) throw abortError();
    savedKeys = Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : [];
    return savedKeys;
  }

  function save(key: string, entry: CacheEntry<V>) {
    if (!codec) return;
    writeDeviceCache(storageKey(key), { v: version, at: entry.at, value: codec.serialize(entry.value) } satisfies Saved, deviceOptions);
    const serial = generation;
    indexWork = indexWork.then(async () => {
      if (serial !== generation) return;
      const keys = await readIndex();
      if (serial !== generation) return;
      const next = [...keys.filter((item) => item !== key), key];
      while (next.length > maxEntries) removeDeviceCache(storageKey(next.shift() as string));
      savedKeys = next;
      writeDeviceCache(indexKey, next);
    }).catch(() => undefined);
  }

  function isFresh(entry: CacheEntry<V>, at = now()): boolean {
    return entry.at > 0 && entry.at > invalidatedAt && at - entry.at < ttlMs;
  }

  function write(key: string, value: V, at = now()) {
    const entry = { value, at };
    touch(key, entry);
    save(key, entry);
    emit(key);
  }

  function peek(key: string): CacheEntry<V> | undefined {
    const entry = held.get(key);
    if (entry) touch(key, entry);
    return entry;
  }

  async function read(key: string): Promise<CacheEntry<V> | null> {
    const inMemory = peek(key);
    if (inMemory) return inMemory;
    if (!codec) return null;
    const serial = generation;
    const stored = await readDeviceCache<Saved>(storageKey(key), deviceOptions);
    if (serial !== generation) throw abortError();
    const usable = stored && stored.v === version && typeof stored.at === "number" ? codec.deserialize(stored.value) : null;
    if (usable === null) {
      // Another version's copy, or one that does not read back: gone, so it is not tried again.
      if (stored) removeDeviceCache(storageKey(key));
      return held.get(key) ?? null;
    }
    // A write may have landed while the device was being read; keep the newer one.
    if (!held.has(key)) touch(key, { value: usable, at: stored!.at });
    return held.get(key) ?? null;
  }

  /** Change an entry's value without making it look newer or older than it is. Does nothing for an entry not held. */
  function patch(key: string, change: (value: V) => V) {
    const entry = held.get(key);
    if (!entry) return;
    const next = { value: change(entry.value), at: entry.at };
    touch(key, next);
    save(key, next);
    emit(key);
  }

  /** Make one held entry stale. Its value stays, to fill the screen while it is loaded again. */
  function invalidate(key: string) {
    const entry = held.get(key);
    if (!entry || entry.at === 0) return;
    const next = { value: entry.value, at: 0 };
    held.set(key, next);
    save(key, next);
    emit(key);
  }

  /** Make every entry stale, including any request that started before this moment. */
  function invalidateAll(at = now()) {
    invalidatedAt = at;
  }

  /**
   * Fetch the value for `key`, once however many ask at the same time, and keep it. `signal` only stops this caller
   * waiting. The entry counts as of when the request started.
   */
  function load(key: string, fetch: () => Promise<V>, signal?: AbortSignal): Promise<V> {
    if (signal?.aborted) return Promise.reject(abortError());
    let request = running.get(key);
    if (!request) {
      const startedAt = now();
      const serial = generation;
      request = fetch().then((value) => {
        if (serial !== generation) throw abortError();
        failedAt.delete(key);
        write(key, value, startedAt);
        return value;
      }).catch((cause) => { if (serial === generation) failedAt.set(key, now()); throw cause; }).finally(() => { if (running.get(key) === request) running.delete(key); });
      running.set(key, request);
    }
    return waitFor(request, signal);
  }

  /**
   * The value for `key` the way a screen wants it: a fresh entry as it is; a stale one at once, refreshed behind it
   * (not again within `retryMs` of a failure); nothing held, wait for the request.
   */
  async function get(key: string, fetch: () => Promise<V>, signal?: AbortSignal): Promise<V> {
    const serial = generation;
    const entry = await read(key);
    if (serial !== generation) throw abortError();
    if (entry && isFresh(entry)) return entry.value;
    if (entry) {
      const failed = failedAt.get(key);
      if (!running.has(key) && (failed === undefined || now() - failed >= retryMs)) void load(key, fetch).catch(() => undefined);
      return entry.value;
    }
    return load(key, fetch, signal);
  }

  /**
   * For a screen that shows a saved copy straight away: `show` gets the held or saved value at once (fresh = false),
   * then the network's answer (fresh = true) unless the saved one is still fresh and `force` is not set. Rejects only
   * when the network fails; whatever was shown stays on screen.
   */
  async function paint(key: string, fetch: () => Promise<V>, show: (value: V, fresh: boolean) => void, options: { force?: boolean; signal?: AbortSignal } = {}): Promise<void> {
    const saved = peek(key) ?? await read(key).catch(() => null);
    if (options.signal?.aborted) return;
    if (saved) show(saved.value, false);
    if (saved && !options.force && isFresh(saved)) return;
    const value = await load(key, fetch, options.signal);
    show(value, true);
  }

  function subscribe(listener: (key: string) => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  /** The held entry for `key`, re-read by the screen whenever it changes. Does not touch the device or the network. */
  function useEntry(key: string | null): CacheEntry<V> | undefined {
    return useSyncExternalStore(subscribe, () => (key === null ? undefined : held.get(key)), () => undefined);
  }

  /** Sign-out: forget everything in memory (the saved copies go with the rest of the device cache). */
  function forget() {
    generation++;
    const keys = [...held.keys()];
    held.clear();
    running.clear();
    failedAt.clear();
    savedKeys = null;
    invalidatedAt = 0;
    keys.forEach(emit);
  }

  return {
    peek, read, write, patch, invalidate, invalidateAll, isFresh, load, get, paint, subscribe, useEntry, forget,
    keys: () => [...held.keys()],
    invalidatedAt: () => invalidatedAt,
  };
}

export type KeyedCache<V> = ReturnType<typeof createKeyedCache<V>>;
