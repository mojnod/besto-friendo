import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/**
 * Recover downloads that fail or stall.
 *
 *   - A failed image keeps retrying while it is on screen: after 1, 2, 4, 8 and 16 seconds, then
 *     every 30 seconds.
 *   - A successful load wakes failed images in small batches instead of a retry burst.
 *   - Coming back to the app also retries unfinished images, including requests with no callback,
 *     while never force-remounting images that already loaded or displayed.
 *   - An image that has failed IMAGE_MAX_FAILURES times (a broken link, not a blip) stops retrying
 *     on its own and is only tried again when the app comes back to the foreground.
 *
 * JavaScript only (no network-status library), so it ships without a new native build.
 */
export const IMAGE_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000];
export const IMAGE_STEADY_RETRY_MS = 30_000;
/** After this many failed tries a caller hears onError (to show its fallback); retries go on. */
export const IMAGE_FAILURES_BEFORE_FALLBACK = 3;
export const IMAGE_MAX_FAILURES = 8;
/**
 * A download still running after this long is restarted. It is not counted as a failure: on a slow connection a long
 * rail of posters queues behind the first few, and counting the wait as an error used to swap loaded-looking posters
 * for the gray "cover unavailable" fallback. Each further stall of the same image waits twice as long (30 s, 1 min,
 * 2 min, then every 4 min), so a slow download gets room to finish while a hung one is never left gray for good.
 */
export const IMAGE_PENDING_TIMEOUT_MS = 30_000;
export const IMAGE_MAX_PENDING_TIMEOUT_MS = 4 * 60_000;
export const imageStallTimeout = (stalls: number) => Math.min(IMAGE_MAX_PENDING_TIMEOUT_MS, IMAGE_PENDING_TIMEOUT_MS * 2 ** Math.max(0, stalls));
/** A successful load wakes the failed images at most this often, so a busy feed cannot hammer a broken link. */
export const IMAGE_WAKE_INTERVAL_MS = 3_000;

export const imageRetryDelay = (failures: number) => IMAGE_RETRY_DELAYS_MS[failures] ?? IMAGE_STEADY_RETRY_MS;

type Retry = (resuming: boolean) => void;
const waiting = new Set<Retry>();
const exhausted = new Set<Retry>();
const queued = new Map<Retry, boolean>();
const pending = new Map<Retry, { deadline: number; onTimeout: () => void }>();
const DISPLAYED_URI_LIMIT = 1000;
const displayedUris = new Set<string>();

function rememberDisplayedUri(uri: string | null | undefined) {
  if (!uri) return;
  if (displayedUris.has(uri)) displayedUris.delete(uri);
  else if (displayedUris.size >= DISPLAYED_URI_LIMIT) displayedUris.delete(displayedUris.values().next().value!);
  displayedUris.add(uri);
}
export const IMAGE_RETRY_BATCH = 4;
export const IMAGE_RETRY_BATCH_MS = 80;
let drainTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let foreground = true;
let batchUntil = 0, batchUsed = 0;
let lastWake = 0;

function drain() {
  if (drainTimer || !foreground || !queued.size) return;
  const now = Date.now();
  if (now >= batchUntil) { batchUntil = now + IMAGE_RETRY_BATCH_MS; batchUsed = 0; }
  while (queued.size && batchUsed < IMAGE_RETRY_BATCH) {
    const [retry, resuming] = queued.entries().next().value!;
    queued.delete(retry); waiting.delete(retry); exhausted.delete(retry);
    stopPending(retry);
    batchUsed++;
    retry(resuming);
  }
  if (queued.size) drainTimer = setTimeout(() => { drainTimer = null; drain(); }, Math.max(1, batchUntil - now));
}

function schedulePendingTimeout() {
  if (!foreground || pendingTimer != null || !pending.size) return;
  const deadline = Math.min(...[...pending.values()].map((request) => request.deadline));
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    if (!foreground) return;
    const now = Date.now();
    for (const [retry, request] of pending) if (request.deadline <= now) {
      pending.delete(retry);
      request.onTimeout();
    }
    schedulePendingTimeout();
  }, Math.max(1, deadline - Date.now()));
}

function trackPending(retry: Retry, onTimeout: () => void, timeoutMs = IMAGE_PENDING_TIMEOUT_MS) {
  pending.set(retry, { deadline: Date.now() + timeoutMs, onTimeout });
  schedulePendingTimeout();
}

function stopPending(retry: Retry) {
  pending.delete(retry);
  if (!pending.size && pendingTimer != null) { clearTimeout(pendingTimer); pendingTimer = null; }
}

function cancelRetry(retry: Retry) {
  stopPending(retry);
  waiting.delete(retry); exhausted.delete(retry); queued.delete(retry);
  if (!queued.size && drainTimer) { clearTimeout(drainTimer); drainTimer = null; }
}

function run(retries: Set<Retry>, resuming: boolean) {
  for (const retry of retries) queued.set(retry, resuming || queued.get(retry) === true);
  retries.clear();
}

/** Resume includes work still pending and renews the retry budget for images that failed. */
export function retryFailedImages(resuming = false) {
  lastWake = Date.now();
  run(waiting, resuming);
  if (resuming) {
    run(exhausted, true);
    for (const retry of queued.keys()) queued.set(retry, true);
    for (const retry of pending.keys()) {
      queued.set(retry, true);
      stopPending(retry);
    }
  }
  drain();
}

/** An image just loaded: wake the failed ones, at most once per IMAGE_WAKE_INTERVAL_MS. */
function imageGotThrough() {
  if (waiting.size && Date.now() - lastWake >= IMAGE_WAKE_INTERVAL_MS) retryFailedImages();
}

let listening = false;
function listenForResume() {
  if (listening) return;
  listening = true;
  foreground = AppState.currentState !== "background" && AppState.currentState !== "inactive";
  AppState.addEventListener("change", (state) => {
    const wasForeground = foreground;
    foreground = state === "active";
    if (foreground && !wasForeground) retryFailedImages(true);
    if (!foreground) {
      if (drainTimer != null) { clearTimeout(drainTimer); drainTimer = null; }
      if (pendingTimer != null) { clearTimeout(pendingTimer); pendingTimer = null; }
    }
  });
}

type ImageAttempt = { uri: string | null | undefined; attempt: number; state: "pending" | "failed" | "displayed" | "retrying"; reportedLoad: boolean; loaded: boolean };

/**
 * Wire an expo-image to the shared recovery. Use `attempt` in the Image's key so a retry remounts
 * it, and pass the returned image events. `onError` here reaches the caller only after
 * IMAGE_FAILURES_BEFORE_FALLBACK failures, then never again until it loads.
 */
export function useImageRecovery(uri: string | null | undefined, callbacks: { onLoad?: () => void; onError?: () => void } = {}) {
  const [attempt, setAttempt] = useState(0);
  const failures = useRef(0);
  // Stall restarts for this URI; a fresh URI or an app resume starts the count again.
  const stalls = useRef(0);
  const fallbackReported = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retry = useRef<Retry>(() => undefined);
  const current = useRef<ImageAttempt | null>(null);
  const latest = useRef(callbacks);
  const remote = Boolean(uri && /^https?:\/\//i.test(uri));
  useLayoutEffect(() => { latest.current = callbacks; });

  useLayoutEffect(() => {
    listenForResume();
    failures.current = 0;
    stalls.current = 0;
    fallbackReported.current = false;
    const retryNow: Retry = (resuming) => {
      const request = current.current;
      // Never force-remount a request that already loaded or displayed.
      if (!request || request.uri !== uri || request.state === "displayed" || request.loaded) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (resuming) { failures.current = 0; stalls.current = 0; }
      request.state = "retrying";
      setAttempt((value) => value + 1);
    };
    retry.current = retryNow;
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      cancelRetry(retryNow);
    };
  }, [uri]);

  const matchingAttempt = useCallback(() => {
    const request = current.current;
    return request && request.uri === uri && request.attempt === attempt ? request : null;
  }, [uri, attempt]);

  const onDisplay = useCallback(() => {
    const request = matchingAttempt();
    if (!request || request.state === "displayed" || request.state === "retrying") return;
    request.state = "displayed";
    rememberDisplayedUri(request.uri);
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    cancelRetry(retry.current);
    failures.current = 0;
    fallbackReported.current = false;
    // This image got through, so the connection is back: wake every other failed image.
    if (remote) imageGotThrough();
  }, [matchingAttempt, remote]);

  const onLoad = useCallback(() => {
    const request = matchingAttempt();
    if (!request || request.state === "retrying") return;
    request.loaded = true;
    rememberDisplayedUri(request.uri);
    if (!request.reportedLoad) {
      request.reportedLoad = true;
      latest.current.onLoad?.();
    }
    // On Android, memory/disk-cached and transition={0} images often fire onLoad without onDisplay;
    // settle the request here so the 15s watchdog or app resume never unmounts a loaded image to gray.
    onDisplay();
  }, [matchingAttempt, onDisplay]);

  const onError = useCallback(() => {
    const request = matchingAttempt();
    if (!request || request.state !== "pending" || request.loaded) return;
    request.state = "failed";
    stopPending(retry.current);
    if (uri) displayedUris.delete(uri);
    if (!uri) { latest.current.onError?.(); return; }
    const failed = ++failures.current;
    if (failed >= IMAGE_FAILURES_BEFORE_FALLBACK && !fallbackReported.current) {
      fallbackReported.current = true;
      latest.current.onError?.();
    }
    if (failed >= IMAGE_MAX_FAILURES) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      cancelRetry(retry.current); exhausted.add(retry.current); return;
    }
    waiting.add(retry.current);
    if (!timer.current) timer.current = setTimeout(() => {
      timer.current = null;
      if (!queued.has(retry.current)) queued.set(retry.current, false);
      drain();
    }, imageRetryDelay(failed - 1));
  }, [matchingAttempt, uri]);

  // A stalled download: restart it, without counting it toward the fallback.
  const onStall = useCallback(() => {
    const request = matchingAttempt();
    if (!request || request.state !== "pending" || request.loaded || !uri || displayedUris.has(uri)) return;
    stalls.current += 1;
    request.state = "failed";
    stopPending(retry.current);
    waiting.add(retry.current);
    if (!queued.has(retry.current)) queued.set(retry.current, false);
    drain();
  }, [matchingAttempt, uri]);

  const onLoadStart = useCallback(() => {
    const request = matchingAttempt();
    // Android recycled/cached views can fire onLoadStart again on reattach or resize; never wipe a
    // displayed, loaded, or already-failing request back to pending.
    if (!request || request.state !== "pending" || request.loaded) return;
  }, [matchingAttempt]);

  useLayoutEffect(() => {
    const request: ImageAttempt = { uri, attempt, state: "pending", reportedLoad: false, loaded: false };
    const retryNow = retry.current;
    current.current = request;
    // Every attempt is watched; each restart of the same image allows it longer before the next.
    if (remote && !displayedUris.has(uri!)) trackPending(retryNow, onStall, imageStallTimeout(stalls.current));
    return () => {
      stopPending(retryNow);
      if (current.current === request) current.current = null;
    };
  }, [uri, attempt, remote, onStall]);

  return { attempt, onLoadStart, onLoad, onDisplay, onError };
}
