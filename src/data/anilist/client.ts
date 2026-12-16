/**
 * The one way the app talks to AniList (https://docs.anilist.co). Besto Friendo has no server of its own: every
 * read and write goes from the phone straight to AniList's public GraphQL API, signed with the member's own token.
 *
 * AniList allows a small number of requests a minute per IP (30 at the time of writing, sent back in
 * X-RateLimit-Limit). So this client:
 *   - shares one request between identical reads that are in flight together,
 *   - keeps reads for 30 seconds by default and invalidates affected reads after a write,
 *   - reserves allowance at dispatch, prioritizes foreground work and leaves room for taps,
 *   - waits out a 429 (Retry-After) and tries that request once more, instead of failing the screen,
 *   - sends a read once more, after a short pause, when AniList answers with a transient 5xx.
 * Screens should still ask for everything they need in one query (GraphQL aliases or id_in batches, as
 * ./media-cache.ts does for titles).
 */
export const ANILIST_ENDPOINT = "https://graphql.anilist.co";
const DEFAULT_TIMEOUT_MS = 20_000;

export class AniListError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  /** What AniList did answer alongside the error: in a batched write, the aliases that went through. */
  partialData: Record<string, unknown> | null = null;
  constructor(message: string, status: number, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = "AniListError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const isNotFound = (cause: unknown) => cause instanceof AniListError && cause.status === 404;
export const isUnauthorized = (cause: unknown) => cause instanceof AniListError && (cause.status === 401 || /invalid token/i.test(cause.message));

type TokenSource = () => string | null;
let readToken: TokenSource = () => null;
let onUnauthorized: (() => void) | null = null;

/** Set by ../session.ts: where the signed-in member's token comes from, and what to do when AniList rejects it. */
export function configureAniListAuth(source: TokenSource, unauthorized: () => void) {
  readToken = source;
  onUnauthorized = unauthorized;
}

// --- pacing -------------------------------------------------------------------------------------------------------

const MINUTE_MS = 60_000;
const START_GAP_MS = 250;
const BACKGROUND_RESERVE = 3;
const MAX_ACTIVE = 4;
type Priority = "write" | "foreground" | "background";
type RequestSlot = { priority: Priority; signal?: AbortSignal };
type QueueItem = { slot: RequestSlot; start: () => void };
let limit = 30;
let serverRemaining = Infinity;
let serverResetAt = 0;
let blockedUntil = 0;
let active = 0;
let activeBackground = 0;
let lastStart = -Infinity;
let wake: ReturnType<typeof setTimeout> | undefined;
const starts: number[] = [];
const queue: Record<Priority, QueueItem[]> = { write: [], foreground: [], background: [] };

function abortError() {
  const error = new Error("Request cancelled.");
  error.name = "AbortError";
  return error;
}

function foreground(slot: RequestSlot) {
  if (slot.priority !== "background") return;
  slot.priority = "foreground";
  const index = queue.background.findIndex((item) => item.slot === slot);
  if (index < 0) return;
  queue.foreground.push(queue.background.splice(index, 1)[0]);
  dispatch();
}

function dispatch() {
  if (wake !== undefined) clearTimeout(wake);
  wake = undefined;
  const lane = queue.write.length ? "write" : queue.foreground.length ? "foreground" : "background";
  if (!queue[lane].length || active >= MAX_ACTIVE || (lane === "background" && activeBackground >= MAX_ACTIVE - 1)) return;
  const now = Date.now();
  while (starts.length && starts[0] <= now - MINUTE_MS) starts.shift();
  if (now >= serverResetAt) { serverRemaining = Infinity; serverResetAt = 0; }
  const reserve = lane === "background" ? Math.min(BACKGROUND_RESERVE, Math.max(0, limit - 1)) : 0;
  const oldest = starts[starts.length - (limit - reserve)];
  const effectiveRemaining = serverRemaining - active;
  // With under half the minute's budget left, background reads spread out evenly instead of going in one burst; taps
  // and writes keep the short gap so the app still answers at once.
  const gap = lane === "background" && serverRemaining < limit / 2 ? Math.max(START_GAP_MS, MINUTE_MS / limit) : START_GAP_MS;
  const readyAt = Math.max(blockedUntil, lastStart + gap, oldest === undefined ? 0 : oldest + MINUTE_MS,
    effectiveRemaining <= reserve ? serverResetAt : 0);
  if (readyAt > now) { wake = setTimeout(dispatch, readyAt - now); return; }
  const item = queue[lane].shift()!;
  starts.push(now);
  lastStart = now;
  active += 1;
  if (lane === "background") activeBackground += 1;
  item.start();
  dispatch();
}

function schedule<T>(slot: RequestSlot, operation: () => Promise<T>): Promise<T> {
  const { priority, signal } = slot;
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const cancel = () => {
      const lane = queue[slot.priority];
      const index = lane.indexOf(item);
      if (index >= 0) lane.splice(index, 1);
      reject(abortError());
      dispatch();
    };
    const item: QueueItem = { slot, start: () => {
      signal?.removeEventListener("abort", cancel);
      const background = slot.priority === "background";
      void operation().then(resolve, reject).finally(() => {
        active -= 1;
        if (background) activeBackground -= 1;
        dispatch();
      });
    } };
    signal?.addEventListener("abort", cancel, { once: true });
    queue[priority].push(item);
    dispatch();
  });
}

function noteHeaders(headers: Headers) {
  const parsedLimit = Number(headers.get("X-RateLimit-Limit"));
  const parsedRemaining = Number(headers.get("X-RateLimit-Remaining"));
  const parsedReset = Number(headers.get("X-RateLimit-Reset"));
  if (Number.isFinite(parsedLimit) && parsedLimit > 0) limit = parsedLimit;
  if (headers.get("X-RateLimit-Remaining") == null || !Number.isFinite(parsedRemaining)) return;
  const now = Date.now();
  if (now >= serverResetAt || parsedRemaining > serverRemaining) {
    serverRemaining = parsedRemaining;
    serverResetAt = parsedReset * 1000 > now ? parsedReset * 1000 : now + MINUTE_MS;
  } else {
    serverRemaining = Math.min(serverRemaining, parsedRemaining);
    // Successful responses generally omit the reset. Start the estimate once and let it expire.
    if (parsedReset * 1000 > now) serverResetAt = parsedReset * 1000;
  }
}

// --- requests -----------------------------------------------------------------------------------------------------

type CacheTag = "library" | "profile" | "activity" | "media-stats" | "reviews";

export type GqlOptions = {
  signal?: AbortSignal;
  /** Send the member's token. Defaults to whenever one exists, so isFollowing, mediaListEntry and the like resolve. */
  auth?: boolean;
  timeoutMs?: number;
  /**
   * How old a kept answer to this exact read may be and still be used, in ms. Defaults to READ_CACHE_MS; 0 always
   * asks AniList (the answer is still kept for others).
   */
  cacheMs?: number;
  /** false: never keep this answer, for large one-off reads (another member's whole list) that would crowd the rest out. */
  keep?: boolean;
  priority?: "foreground" | "background";
  /** Read dependencies. An empty list is for stable data that member writes cannot change. */
  cacheTags?: readonly CacheTag[];
};

/** How long a read's answer is reused by default. */
export const READ_CACHE_MS = 30_000;
const MAX_KEPT = 300;
const kept = new Map<string, { at: number; data: unknown; tags?: readonly CacheTag[] }>();

const forgetListeners = new Set<() => void>();

/** Runs `listener` when member-scoped AniList caches are cleared (sign-out). */
export function onAniListForget(listener: () => void): () => void {
  forgetListeners.add(listener);
  return () => { forgetListeners.delete(listener); };
}

/** Clears responses when the signed-in member changes. */
export function forgetAniListResponses() {
  kept.clear();
  inFlight.clear();
  for (const listener of [...forgetListeners]) listener();
}

function invalidateResponses(tags?: readonly CacheTag[]) {
  const affected = (held?: readonly CacheTag[]) => !held || held.some((tag) => !tags || tags.includes(tag));
  for (const [key, entry] of kept) if (affected(entry.tags)) kept.delete(key);
  for (const [key, entry] of inFlight) if (affected(entry.tags)) inFlight.delete(key);
}

function keep(key: string, data: unknown, tags?: readonly CacheTag[]) {
  kept.delete(key);
  kept.set(key, { at: Date.now(), data, tags });
  // Oldest first in a Map: drop from the front once full.
  while (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
}

type GqlResponse<T> = { data?: T | null; errors?: { message: string; status?: number }[] };

type SharedRead<T> = { promise: Promise<T>; slot: RequestSlot; controller: AbortController; users: number; tags?: readonly CacheTag[] };
const inFlight = new Map<string, SharedRead<unknown>>();

/** A query (read). A recent answer to the same read is reused; identical reads already on their way share one request. */
export function gql<T>(query: string, variables: Record<string, unknown> = {}, options: GqlOptions = {}): Promise<T> {
  if (options.signal?.aborted) return Promise.reject(abortError());
  const token = options.auth === false ? null : readToken();
  // The token is part of the key so one account never sees another's answers (kept in memory only).
  const key = `${token ?? "public"}|${query}|${JSON.stringify(variables)}`;
  const maxAge = options.cacheMs ?? READ_CACHE_MS;
  const held = kept.get(key);
  if (held && maxAge > 0 && Date.now() - held.at < maxAge) return Promise.resolve(held.data as T);
  let shared = inFlight.get(key) as SharedRead<T> | undefined;
  if (shared?.controller.signal.aborted) shared = undefined;
  if (!shared) {
    const controller = new AbortController();
    const slot = { priority: options.priority ?? "foreground", signal: controller.signal } as const;
    const request: SharedRead<T> = {
      slot, controller, users: 0, tags: options.cacheTags,
      promise: send<T>(query, variables, token, slot, options.timeoutMs)
        .then((data) => {
          if (inFlight.get(key) === request && options.keep !== false && !controller.signal.aborted) keep(key, data, request.tags);
          return data;
        }).finally(() => { if (inFlight.get(key) === request) inFlight.delete(key); }),
    };
    inFlight.set(key, request);
    shared = request;
  } else if (options.priority !== "background") foreground(shared.slot);
  const request = shared;
  request.users += 1;
  return withSignal(request.promise, options.signal).finally(() => {
    if (--request.users === 0) request.controller.abort();
  });
}

/** A mutation (write). Never shared and never retried after it may have reached AniList, except on a 429. */
export function mutate<T>(query: string, variables: Record<string, unknown> = {}, options: Pick<GqlOptions, "signal" | "timeoutMs"> & { invalidate?: readonly CacheTag[] } = {}): Promise<T> {
  const token = readToken();
  if (!token) return Promise.reject(new AniListError("Sign in with AniList first.", 401));
  return send<T>(query, variables, token, { priority: "write", signal: options.signal }, options.timeoutMs).then((data) => {
    invalidateResponses(options.invalidate);
    return data;
  }, (cause: unknown) => {
    // A write can land even when its acknowledgement is lost.
    if (cause instanceof AniListError && (cause.status === 0 || cause.status === 408 || cause.status >= 500)) invalidateResponses(options.invalidate);
    throw cause;
  });
}

function withSignal<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(abortError());
    signal.addEventListener("abort", stop, { once: true });
    void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** How long a read waits before its one retry after AniList answers 500/502/503/504. */
export const SERVER_ERROR_RETRY_MS = 1_500;

/**
 * AniList's heavier reads (the Following feed above all) sometimes answer "Internal Server Error" while its own cache
 * is cold and then succeed a moment later. A read is safe to send again, so it gets one paced retry; a write never
 * does, since the first one may have landed.
 */
export const isTransientServerError = (cause: unknown) => cause instanceof AniListError && cause.status >= 500 && cause.status <= 504;

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(abortError()); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

async function send<T>(query: string, variables: Record<string, unknown>, token: string | null, slot: RequestSlot, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  try {
    return await schedule(slot, () => post<T>(query, variables, token, slot, timeoutMs));
  } catch (cause) {
    if (cause instanceof AniListError && cause.status === 429) return schedule(slot, () => post<T>(query, variables, token, slot, timeoutMs));
    if (slot.priority !== "write" && isTransientServerError(cause)) {
      await pause(SERVER_ERROR_RETRY_MS, slot.signal);
      return schedule(slot, () => post<T>(query, variables, token, slot, timeoutMs));
    }
    throw cause;
  }
}

async function post<T>(query: string, variables: Record<string, unknown>, token: string | null, slot: RequestSlot, timeoutMs: number): Promise<T> {
  if (token && token !== readToken()) throw abortError();
  const controller = new AbortController();
  // A write already sent must finish so an acknowledgement can invalidate its cached reads.
  const signal = slot.priority === "write" ? undefined : slot.signal;
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(ANILIST_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    noteHeaders(response.headers);
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("Retry-After")) || 60;
      const reset = Number(response.headers.get("X-RateLimit-Reset")) * 1000;
      blockedUntil = Math.max(blockedUntil, Date.now() + retryAfter * 1000, reset || 0);
      serverRemaining = 0;
      serverResetAt = blockedUntil;
      throw new AniListError("AniList is busy right now. Try again in a minute.", 429, retryAfter);
    }
    let body: GqlResponse<T>;
    try {
      body = await response.json() as GqlResponse<T>;
    } catch {
      throw new AniListError(`AniList answered with an unreadable response (HTTP ${response.status}).`, response.ok ? 502 : response.status);
    }
    const first = body.errors?.[0];
    if (first) {
      const status = first.status ?? (response.ok ? 400 : response.status);
      const error = new AniListError(first.message || "AniList could not complete that request.", status);
      if (token && token === readToken() && isUnauthorized(error)) onUnauthorized?.();
      // A read can show successful aliases when another alias failed, as long as at least one root field resolved.
      if (body.data && status !== 401 && slot.priority !== "write" && Object.values(body.data as Record<string, unknown>).some((value) => value != null)) return body.data;
      if (body.data && typeof body.data === "object") error.partialData = body.data as Record<string, unknown>;
      throw error;
    }
    if (!response.ok || body.data == null) throw new AniListError(`AniList request failed (HTTP ${response.status}).`, response.ok ? 502 : response.status);
    return body.data;
  } catch (cause) {
    if (signal?.aborted) throw abortError();
    if (controller.signal.aborted) throw new AniListError("AniList took too long to answer. Check your connection and try again.", 408);
    if (cause instanceof AniListError) throw cause;
    throw new AniListError(cause instanceof Error && cause.message ? `Could not reach AniList: ${cause.message}` : "Could not reach AniList. Check your connection.", 0);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
