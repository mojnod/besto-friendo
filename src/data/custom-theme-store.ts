import { EMPTY_LIBRARY, parseLibrary, type ThemeLibrary } from "../design/custom-theme";
import { themeRequest } from "./theme-request";

export type ThemeRecord = { library: ThemeLibrary; revision: number };
type Cached = ThemeRecord & { pending: boolean };
export type ThemeStorage = { getItem: (key: string) => Promise<string | null>; setItem: (key: string, value: string) => Promise<void> };
export type ThemeRemote = { read: (signal?: AbortSignal) => Promise<ThemeRecord>; write: (library: ThemeLibrary, revision: number, signal?: AbortSignal) => Promise<ThemeRecord> };
export const themeStorageKey = (userId: string) => `besto:custom-themes:v1:${userId}`;

/** Account-scoped durable outbox. A revision conflict preserves local work until explicitly reloaded. */
export function createCustomThemeStore(userId: string, storage: ThemeStorage, remote: ThemeRemote, initialLibrary = EMPTY_LIBRARY) {
  let state: Cached = { library: initialLibrary, revision: 0, pending: false };
  let loadError: Error | null = null;
  let queue = Promise.resolve();
  const key = themeStorageKey(userId);
  const save = async (next: Cached) => { await storage.setItem(key, JSON.stringify(next)); state = next; };
  const serial = <T>(action: () => Promise<T>): Promise<T> => {
    const result = queue.then(action);
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  return {
    get: () => state,
    load: () => serial(async () => {
      const raw = await storage.getItem(key);
      if (!raw) return state;
      try {
        const cached = JSON.parse(raw) as Cached;
        const library = parseLibrary(cached.library);
        if (!library || !Number.isSafeInteger(cached.revision) || cached.revision < 0 || typeof cached.pending !== "boolean") throw new Error();
        state = { library, revision: cached.revision, pending: cached.pending };
      } catch { loadError = new Error("Saved themes use an invalid or newer format. They have been kept on this device."); throw loadError; }
      return state;
    }),
    refresh: (discardPending = false) => serial(async () => {
      if (loadError && !discardPending) throw loadError;
      const result = await themeRequest((signal) => state.pending && !discardPending ? remote.write(state.library, state.revision, signal) : remote.read(signal));
      if (!parseLibrary(result.library) || !Number.isSafeInteger(result.revision) || result.revision < 0) throw new Error("The synced theme format is not supported. Your local themes were kept.");
      // No account row yet: retain the existing device preset during rollout.
      if (result.revision === 0 && !state.pending && !discardPending) return state;
      await save({ ...result, pending: false });
      loadError = null;
      return state;
    }),
    commit: (library: ThemeLibrary | ((previous: ThemeLibrary) => ThemeLibrary)) => serial(async () => {
      if (loadError) throw loadError;
      const valid = parseLibrary(typeof library === "function" ? library(state.library) : library);
      if (!valid) throw new Error("Choose a valid theme and a name of 1–40 characters. You can save up to 20 themes.");
      // Do not report success if disk fails. Network failures leave a durable, visible pending edit.
      await save({ ...state, library: valid, pending: true });
      try {
        const synced = await themeRequest((signal) => remote.write(valid, state.revision, signal));
        if (!parseLibrary(synced.library) || !Number.isSafeInteger(synced.revision) || synced.revision < 1) throw new Error("The synced theme format is not supported. Your local themes were kept.");
        await save({ ...synced, pending: false });
        return { ...state, error: null };
      } catch (error) { return { ...state, error }; }
    }),
  };
}
