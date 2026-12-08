/**
 * The one way the app talks to AniList (https://docs.anilist.co). Besto Friendo has no server of its own: every
 * read and write goes from the phone straight to AniList's public GraphQL API, signed with the member's own token.
 *
 * AniList allows a small number of requests a minute per IP (30 at the time of writing, sent back in
 * X-RateLimit-Limit). So this client:
 *   - shares one request between identical reads that are in flight together,
 *   - keeps every read's answer for a short while (30 seconds unless the caller asks for longer or none), so a screen
 *     opened again, a tab switched back to or two components wanting the same thing make one request, not several.
 *     Any write, sign-out or pull-to-refresh clears what is kept, so nothing stale outlives a change,
 *   - spaces requests out once the remaining allowance runs low, rather than spending it in one burst,
 *   - waits out a 429 (Retry-After) and tries that request once more, instead of failing the screen.
 * Screens should still ask for everything they need in one query (GraphQL aliases or id_in batches, as
 * ./media-cache.ts does for titles).
 */
export const ANILIST_ENDPOINT = "https://graphql.anilist.co";
const DEFAULT_TIMEOUT_MS = 20_000;

export class AniListError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | null;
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

let limit = 30;
let remaining = 30;
let resetAt = 0;
let blockedUntil = 0;
let chain: Promise<void> = Promise.resolve();

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (ms <= 0) { resolve(); return; }
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
  const stop = () => { clearTimeout(timer); reject(abortError()); };
  signal?.addEventListener("abort", stop, { once: true });
});

function abortError() {
  const error = new Error("Request cancelled.");
  error.name = "AbortError";
  return error;
}

/** How long to hold the next request so the allowance lasts until AniList resets it. */
export function paceDelay(now: number, state: { limit: number; remaining: number; resetAt: number; blockedUntil: number }): number {
  if (state.blockedUntil > now) return state.blockedUntil - now;
  // Plenty left: no wait. The last few of the minute are spread across what is left of it.
  if (state.remaining > Math.max(3, Math.floor(state.limit / 5))) return 0;
  const window = Math.max(0, state.resetAt - now);
  if (state.remaining <= 0) return window;
  return Math.min(window, Math.floor(window / (state.remaining + 1)));
}

function takeTurn(signal?: AbortSignal): Promise<void> {
  const turn = chain.then(() => sleep(paceDelay(Date.now(), { limit, remaining, resetAt, blockedUntil }), signal));
  // One failed wait (an abort) must not stall everyone queued behind it.
  chain = turn.catch(() => undefined);
  return turn;
}

function noteHeaders(headers: Headers) {
  const parsedLimit = Number(headers.get("X-RateLimit-Limit"));
  const parsedRemaining = Number(headers.get("X-RateLimit-Remaining"));
  const parsedReset = Number(headers.get("X-RateLimit-Reset"));
  if (Number.isFinite(parsedLimit) && parsedLimit > 0) limit = parsedLimit;
  if (headers.get("X-RateLimit-Remaining") != null && Number.isFinite(parsedRemaining)) remaining = parsedRemaining;
  // AniList sends the reset as a Unix time on 429s only; otherwise the window is a rolling minute.
  resetAt = Number.isFinite(parsedReset) && parsedReset > 0 ? parsedReset * 1000 : Date.now() + 60_000;
}

// --- requests -----------------------------------------------------------------------------------------------------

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
};

/** How long a read's answer is reused by default. */
export const READ_CACHE_MS = 30_000;
const MAX_KEPT = 300;
const kept = new Map<string, { at: number; data: unknown }>();
/** Bumped on every clear, so a read that was already on its way when a write landed is not kept afterwards. */
let generation = 0;

/** Forgets every kept answer: after a write, on sign-out, and when the member pulls to refresh. */
export function forgetAniListResponses() { kept.clear(); generation += 1; }

function keep(key: string, data: unknown) {
  kept.delete(key);
  kept.set(key, { at: Date.now(), data });
  // Oldest first in a Map: drop from the front once full.
  while (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
}

type GqlResponse<T> = { data?: T | null; errors?: { message: string; status?: number }[] };

const inFlight = new Map<string, Promise<unknown>>();

/** A query (read). A recent answer to the same read is reused; identical reads already on their way share one request. */
export function gql<T>(query: string, variables: Record<string, unknown> = {}, options: GqlOptions = {}): Promise<T> {
  const token = options.auth === false ? null : readToken();
  // The token is part of the key so one account never sees another's answers (kept in memory only).
  const key = `${token ?? "public"}|${query}|${JSON.stringify(variables)}`;
  const maxAge = options.cacheMs ?? READ_CACHE_MS;
  const held = kept.get(key);
  if (held && maxAge > 0 && Date.now() - held.at < maxAge) return options.signal?.aborted ? Promise.reject(abortError()) : Promise.resolve(held.data as T);
  const pending = inFlight.get(key) as Promise<T> | undefined;
  const started = generation;
  const shared = pending ?? send<T>(query, variables, token, options.timeoutMs)
    .then((data) => { if (started === generation && options.keep !== false) keep(key, data); return data; })
    .finally(() => inFlight.delete(key));
  if (!pending) inFlight.set(key, shared);
  return options.signal ? withSignal(shared, options.signal) : shared;
}

/** A mutation (write). Never shared and never retried after it may have reached AniList, except on a 429. */
export function mutate<T>(query: string, variables: Record<string, unknown> = {}, options: Omit<GqlOptions, "auth"> = {}): Promise<T> {
  const token = readToken();
  if (!token) return Promise.reject(new AniListError("Sign in with AniList first.", 401));
  // Whatever was kept may now be out of date (a like count, a list entry, a follow).
  const write = send<T>(query, variables, token, options.timeoutMs).finally(forgetAniListResponses);
  return withSignal(write, options.signal);
}

function withSignal<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(abortError());
    signal.addEventListener("abort", stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

async function send<T>(query: string, variables: Record<string, unknown>, token: string | null, timeoutMs = DEFAULT_TIMEOUT_MS, attempt = 0): Promise<T> {
  await takeTurn();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(ANILIST_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
  } catch (cause) {
    if (controller.signal.aborted) throw new AniListError("AniList took too long to answer. Check your connection and try again.", 408);
    throw new AniListError(cause instanceof Error && cause.message ? `Could not reach AniList: ${cause.message}` : "Could not reach AniList. Check your connection.", 0);
  } finally {
    clearTimeout(timer);
  }
  noteHeaders(response.headers);
  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("Retry-After")) || 60;
    blockedUntil = Date.now() + retryAfter * 1000;
    remaining = 0;
    if (attempt === 0) return send<T>(query, variables, token, timeoutMs, 1);
    throw new AniListError("AniList is busy right now. Try again in a minute.", 429, retryAfter);
  }
  let body: GqlResponse<T>;
  try {
    body = await response.json() as GqlResponse<T>;
  } catch {
    throw new AniListError(`AniList answered with an unreadable response (HTTP ${response.status}).`, response.status || 500);
  }
  const first = body.errors?.[0];
  if (first) {
    const status = first.status ?? response.status ?? 500;
    const error = new AniListError(first.message || "AniList could not complete that request.", status);
    if (token && isUnauthorized(error)) onUnauthorized?.();
    // Partial data (one alias failed, e.g. a private list) is still useful to the caller.
    if (body.data && status !== 401) return body.data;
    throw error;
  }
  if (!response.ok || body.data == null) throw new AniListError(`AniList request failed (HTTP ${response.status}).`, response.status || 500);
  return body.data;
}

/** For tests: forget pacing state. */
export function resetAniListPacing() {
  limit = 30; remaining = 30; resetAt = 0; blockedUntil = 0; chain = Promise.resolve(); inFlight.clear(); kept.clear();
}
