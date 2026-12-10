import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Small per-member records that only ever live on this phone: episode follows, past rewatch dates, muted members,
 * dismissed recommendations and the like. AniList has nowhere to put them and Besto Friendo has no server, so they
 * stay here. Each record is one JSON value under "besto:local:v1:<name>:<member id>".
 *
 * Reads are cached in memory after the first, and writes go through a queue so two quick changes never land out
 * of order.
 */
const PREFIX = "besto:local:v1:";
const memory = new Map<string, unknown>();
let writes = Promise.resolve();
const updates = new Map<string, Promise<unknown>>();

const keyFor = (name: string, userId: string | null) => `${PREFIX}${name}:${userId ?? "guest"}`;

export async function readLocal<T>(name: string, userId: string | null, fallback: T): Promise<T> {
  const key = keyFor(name, userId);
  if (memory.has(key)) return memory.get(key) as T;
  try {
    await writes;
    const raw = await AsyncStorage.getItem(key);
    const value = raw == null ? fallback : JSON.parse(raw) as T;
    if (!memory.has(key)) memory.set(key, value);
    return memory.get(key) as T;
  } catch {
    return fallback;
  }
}

export function readLocalSync<T>(name: string, userId: string | null): T | undefined {
  return memory.get(keyFor(name, userId)) as T | undefined;
}

export function writeLocal<T>(name: string, userId: string | null, value: T): Promise<void> {
  const key = keyFor(name, userId);
  memory.set(key, value);
  writes = writes.then(() => AsyncStorage.setItem(key, JSON.stringify(value))).catch(() => undefined);
  return writes;
}

export async function updateLocal<T>(name: string, userId: string | null, fallback: T, change: (current: T) => T): Promise<T> {
  const key = keyFor(name, userId);
  const update = (updates.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const next = change(await readLocal(name, userId, fallback));
    await writeLocal(name, userId, next);
    return next;
  });
  updates.set(key, update);
  try { return await update; }
  finally { if (updates.get(key) === update) updates.delete(key); }
}

/** Everything this file keeps, for every member (sign-out with "erase data on this phone"). */
export async function eraseLocal(): Promise<void> {
  await Promise.allSettled(updates.values());
  memory.clear();
  await writes;
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(PREFIX));
  if (keys.length) await AsyncStorage.multiRemove(keys);
}
