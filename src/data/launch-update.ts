import { AppState } from "react-native";
import * as Updates from "expo-updates";

/**
 * Over-the-air updates, applied as soon as the app sees them.
 *
 * By default expo-updates only downloads a new update in the background while the app starts, and
 * runs it on the next cold start, so a member had to open the app twice to see a fix. Here:
 *
 * - At launch the app asks for an update without holding the splash: most launches have none, and the
 *   check is a network round trip. When one is found within CHECK_BUDGET_MS, an Updating screen with a
 *   progress bar (UpdateSplash) covers the app while it downloads, and the app reloads into it. Found
 *   later, or a download past DOWNLOAD_BUDGET_MS, and it carries on quietly for the next start.
 * - Coming back to the app after AWAY_MS or more, it checks again. A new update is downloaded
 *   and the app reloads into it then, since after that long the member is starting fresh anyway.
 *
 * Off in development builds and when updates are disabled. An emergency launch (the last update
 * failed to start, so the built-in bundle is running) never reloads, so a bad update cannot loop.
 */
export const CHECK_BUDGET_MS = 3000;
export const DOWNLOAD_BUDGET_MS = 15000;
export const AWAY_MS = 30 * 60 * 1000;
export const RELOAD_SCREEN = { reloadScreenOptions: { backgroundColor: "#101112", fade: true } };

type UpdatesApi = Pick<typeof Updates, "isEnabled" | "isEmergencyLaunch" | "checkForUpdateAsync" | "fetchUpdateAsync" | "reloadAsync">;
type LaunchOptions = { checkMs?: number; downloadMs?: number; dev?: boolean; onDownloading?: () => void };
const downloads = new WeakMap<UpdatesApi, Promise<boolean>>();

/** Downloads a waiting update and says whether there is a new one to reload into. Never throws. */
export function downloadUpdate(updates: UpdatesApi = Updates): Promise<boolean> {
  if (!updates.isEnabled || updates.isEmergencyLaunch) return Promise.resolve(false);
  const pending = downloads.get(updates);
  if (pending) return pending;
  let timer: ReturnType<typeof setTimeout>;
  let expired = false;
  const request = Promise.race([
    (async () => {
      const check = await updates.checkForUpdateAsync();
      if (expired || !check.isAvailable) return false;
      return (await updates.fetchUpdateAsync()).isNew;
    })(),
    new Promise<false>((resolve) => { timer = setTimeout(() => { expired = true; resolve(false); }, CHECK_BUDGET_MS + DOWNLOAD_BUDGET_MS); }),
  ]).catch(() => false).finally(() => {
    clearTimeout(timer);
    if (downloads.get(updates) === request) downloads.delete(updates);
  });
  downloads.set(updates, request);
  return request;
}

/**
 * At launch: resolves once the Updating screen can go: right away when there is nothing new, and after
 * the check and download budgets at most. `onDownloading` fires when an update starts coming down. When it
 * arrives in time, the app reloads into it instead (and this never resolves, as the JS is replaced).
 */
export function applyUpdateOnLaunch(updates: UpdatesApi = Updates, { checkMs = CHECK_BUDGET_MS, downloadMs = DOWNLOAD_BUDGET_MS, dev = __DEV__, onDownloading }: LaunchOptions = {}): Promise<void> {
  if (dev || !updates.isEnabled || updates.isEmergencyLaunch) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    let timer = setTimeout(() => finish(), checkMs);
    function finish() { if (done) return; done = true; clearTimeout(timer); resolve(); }
    void (async () => {
      try {
        const check = await updates.checkForUpdateAsync();
        if (done || !check.isAvailable || AppState.currentState !== "active") return finish();
        clearTimeout(timer);
        timer = setTimeout(() => finish(), downloadMs);
        onDownloading?.();
        const fetched = await updates.fetchUpdateAsync();
        // Too late to swap it in: the member is in the app now, and the next start runs it.
        if (done || !fetched.isNew || AppState.currentState !== "active") return finish();
        clearTimeout(timer);
        // Start the fallback before awaiting native reload: reloadAsync itself can stall.
        timer = setTimeout(() => finish(), 3000);
        await updates.reloadAsync(RELOAD_SCREEN);
      } catch {
        finish();
      }
    })();
  });
}

/** Reloads into a new update when the member comes back after AWAY_MS or more. Returns the unsubscribe. */
export function applyUpdateOnReturn(updates: UpdatesApi = Updates, awayMs = AWAY_MS, dev = __DEV__, now = () => Date.now()): () => void {
  if (dev) return () => undefined;
  let leftAt: number | null = null;
  let generation = 0, active = true;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background") { generation++; leftAt = now(); return; }
    if (state !== "active" || leftAt === null) return;
    const away = now() - leftAt;
    leftAt = null;
    if (away < awayMs) return;
    const requestGeneration = generation;
    void downloadUpdate(updates).then((isNew) => {
      if (active && requestGeneration === generation && isNew && AppState.currentState === "active") void updates.reloadAsync(RELOAD_SCREEN).catch(() => undefined);
    });
  });
  return () => { active = false; generation++; subscription.remove(); };
}
