import AsyncStorage from "@react-native-async-storage/async-storage";
import { isSealed, openValue, sealValue } from "./secure-storage";

// Last-known copies of slow, per-member screens (library, schedule), so a cold start
// can paint them immediately while the network refresh runs. Every key starts with
// this prefix and includes the member's id; sign-out clears them all.
export const DEVICE_CACHE_PREFIX = "besto:cache:v1:";

// Android's AsyncStorage reads each value through a ~2 MB cursor window. Skip anything
// near that rather than write a value that cannot be read back.
const MAX_CHARS = 1_500_000;

/** `sealed`: keep the copy encrypted (secure-storage.ts), for private things such as direct messages. */
export type DeviceCacheOptions = { sealed?: boolean };

// Sealing waits for the key, so a sealed write lands a moment after it is asked for. Each write and removal takes a
// number, and a write lands only if nothing newer was asked for that key meanwhile: a removal, or sign-out clearing
// everything, is never undone by a write that was still sealing.
let turn = 0;
let generation = 0;
const latest = new Map<string, number>();
const sealing = new Set<number>();
let mutations = Promise.resolve();

function enqueueMutation(mutate: () => Promise<void> | void): Promise<void> {
  mutations = mutations.then(mutate).catch(() => undefined);
  return mutations;
}

export async function readDeviceCache<T>(key: string, options: DeviceCacheOptions = {}): Promise<T | null> {
  const readGeneration = generation;
  const revision = latest.get(key);
  const isCurrent = () => readGeneration === generation && revision === latest.get(key);
  try {
    await mutations;
    if (!isCurrent() || (revision !== undefined && sealing.has(revision))) return null;
    const raw = await AsyncStorage.getItem(DEVICE_CACHE_PREFIX + key);
    if (!raw || !isCurrent()) return null;
    const text = await openValue(DEVICE_CACHE_PREFIX + key, raw);
    if (!isCurrent()) return null;
    if (text == null) {
      removeDeviceCache(key);
      return null;
    }
    // Saved before this copy was sealed: seal it now, so it does not stay readable until its next change.
    if (options.sealed && !isSealed(raw)) store(key, text, true);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function store(key: string, raw: string, sealed: boolean) {
  const mine = ++turn;
  latest.set(key, mine);
  const name = DEVICE_CACHE_PREFIX + key;
  const commit = (value: string) => enqueueMutation(() => {
    if (latest.get(key) === mine) return AsyncStorage.setItem(name, value);
  });
  if (sealed) {
    sealing.add(mine);
    void sealValue(name, raw).then(commit).catch(() => undefined).finally(() => { sealing.delete(mine); });
  } else void commit(raw);
}

export function writeDeviceCache(key: string, value: unknown, options: DeviceCacheOptions = {}) {
  try {
    const raw = JSON.stringify(value);
    if (raw.length > MAX_CHARS) return;
    store(key, raw, options.sealed === true);
  } catch { /* A cache write must never break the screen that asked for it. */ }
}

/** Remove one saved copy (a cache dropping an entry it no longer keeps). */
export function removeDeviceCache(key: string) {
  latest.set(key, ++turn);
  void enqueueMutation(() => AsyncStorage.removeItem(DEVICE_CACHE_PREFIX + key));
}

export function clearDeviceCache(): Promise<void> {
  // Discard reads and sealed writes that are still in flight. Writes requested after this clear run behind it.
  generation++;
  latest.clear();
  return enqueueMutation(async () => {
    const keys = await AsyncStorage.getAllKeys();
    const ours = keys.filter((key) => key.startsWith(DEVICE_CACHE_PREFIX));
    if (ours.length) await AsyncStorage.multiRemove(ours);
  });
}
