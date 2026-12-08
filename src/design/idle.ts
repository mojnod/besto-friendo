/**
 * Runs `task` after `delayMs` and once the JS thread is idle (React Native's
 * `requestIdleCallback`, which replaces the deprecated InteractionManager), and at the latest
 * a second after that. Returns a function that cancels it.
 */
export function runWhenIdle(task: () => void, delayMs = 0): () => void {
  let idle: number | undefined;
  const timer = setTimeout(() => {
    if (typeof requestIdleCallback === "function") idle = requestIdleCallback(() => task(), { timeout: 1000 });
    else task();
  }, delayMs);
  return () => {
    clearTimeout(timer);
    if (idle != null && typeof cancelIdleCallback === "function") cancelIdleCallback(idle);
  };
}

/** Spread independent warmups across idle turns instead of mounting several screens in one JS task. */
export function runIdleTasks(tasks: readonly (() => void)[], delayMs = 0, spacingMs = 0): () => void {
  let cancelled = false;
  let index = 0;
  let cancel: (() => void) | undefined;
  const next = () => {
    if (cancelled || index >= tasks.length) return;
    try { tasks[index++](); }
    finally { if (!cancelled && index < tasks.length) cancel = runWhenIdle(next, spacingMs); }
  };
  cancel = runWhenIdle(next, delayMs);
  return () => { cancelled = true; cancel?.(); };
}

/** How long since the last touch background work waits for, and when that was (noteTouch, from the root view). */
const UNTOUCHED_MS = 2000;
let lastTouchAt = Number.NEGATIVE_INFINITY;
export function noteTouch() { lastTouchAt = Date.now(); }

/**
 * Runs `task` once the JS thread has settled, and nobody has touched the screen for UNTOUCHED_MS: no tick of a short timer running late for `quietMs` in a row. Startup
 * reads (the library, the catalog, Home's feeds) keep it busy for a few seconds, longer on a slow phone, and anything
 * started meanwhile made taps wait behind it. A wait on the clock alone guesses at that; this measures it. Runs at
 * the latest after `maxWaitMs`. Returns a function that cancels it.
 */
export function runWhenSettled(task: () => void, quietMs = 1500, maxWaitMs = 15000, tickMs = 100, lateMs = 60): () => void {
  const start = Date.now();
  let last = start;
  let quietSince = start;
  let done = false;
  const timer = setInterval(() => {
    const now = Date.now();
    if (now - last - tickMs > lateMs) quietSince = now;
    last = now;
    // Not while someone is using the app either: work started between taps made the next tap wait.
    const untouched = now - lastTouchAt >= UNTOUCHED_MS;
    if ((now - quietSince < quietMs || !untouched) && now - start < maxWaitMs) return;
    done = true;
    clearInterval(timer);
    task();
  }, tickMs);
  return () => { if (!done) clearInterval(timer); done = true; };
}

/** `tasks` one after another, each once the thread has settled again after the last (runWhenSettled). */
export function runSettledTasks(tasks: readonly (() => void)[], quietMs = 1500, maxWaitMs = 15000): () => void {
  let index = 0;
  let cancel: (() => void) | undefined;
  let cancelled = false;
  const next = () => {
    if (cancelled || index >= tasks.length) return;
    try { tasks[index++](); }
    finally { if (!cancelled && index < tasks.length) cancel = runWhenSettled(next, quietMs, maxWaitMs); }
  };
  cancel = runWhenSettled(next, quietMs, maxWaitMs);
  return () => { cancelled = true; cancel?.(); };
}
