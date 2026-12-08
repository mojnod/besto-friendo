import AsyncStorage from "@react-native-async-storage/async-storage";
import * as StoreReview from "expo-store-review";
import { getActiveQuickLogUserId, getCachedQuickLogLibrary } from "./quick-log";

/**
 * Asking for a Play Store review, through Google Play's in-app review sheet (expo-store-review). Google decides
 * whether the sheet actually appears and limits how often; the app only asks, and only at a good moment for a member
 * who clearly uses the app:
 *   - after a good moment: a rating of 8 or more saved for a title, or the Persona reveal;
 *   - at least REVIEW_MIN_DAYS since this device first opened the app, REVIEW_MIN_SESSIONS opens, and
 *     REVIEW_MIN_RATINGS ratings;
 *   - at most once every REVIEW_COOLDOWN_DAYS on this device;
 *   - never within POPUP_GAP_MS of another popup (the episode reaction prompt), so two never stack.
 * Nothing is offered for a review and nobody is asked first whether they are happy: Play's policy forbids both.
 */
export const REVIEW_MIN_DAYS = 7;
export const REVIEW_MIN_SESSIONS = 5;
export const REVIEW_MIN_RATINGS = 20;
export const REVIEW_COOLDOWN_DAYS = 90;
const POPUP_GAP_MS = 30_000;
/** Lets the moment that earned it (a notice, a closing sheet) settle before the sheet opens. */
const ASK_DELAY_MS = 1_500;
const DAY_MS = 86_400_000;
const KEY = "besto.review-prompt.v1";

export type ReviewState = { firstOpenedAt: number; sessions: number; lastAskedAt: number | null };
let state: ReviewState | null = null;
let lastPopupAt = 0;
let asking = false;

async function readState(now: number): Promise<ReviewState> {
  if (state) return state;
  try {
    const stored = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "null") as Partial<ReviewState> | null;
    state = { firstOpenedAt: Number(stored?.firstOpenedAt) || now, sessions: Number(stored?.sessions) || 0, lastAskedAt: stored?.lastAskedAt ? Number(stored.lastAskedAt) : null };
  } catch { state = { firstOpenedAt: now, sessions: 0, lastAskedAt: null }; }
  return state;
}
function writeState(next: ReviewState) {
  state = next;
  void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
}

/** Count an app open (once per launch, from the root layout). */
export async function noteAppOpened(now = Date.now()) {
  const current = await readState(now);
  writeState({ ...current, sessions: current.sessions + 1 });
}

/** Another popup just showed (the episode reaction prompt); the review sheet waits for the next good moment. */
export function notePopupShown(now = Date.now()) { lastPopupAt = now; }

/** Whether this device may be asked now, given its history and the member's rating count. */
export function mayAsk(current: ReviewState, ratings: number, now: number, popupAt = lastPopupAt): boolean {
  return now - current.firstOpenedAt >= REVIEW_MIN_DAYS * DAY_MS
    && current.sessions >= REVIEW_MIN_SESSIONS
    && ratings >= REVIEW_MIN_RATINGS
    && (current.lastAskedAt == null || now - current.lastAskedAt >= REVIEW_COOLDOWN_DAYS * DAY_MS)
    && now - popupAt >= POPUP_GAP_MS;
}

function ratedCount() {
  const userId = getActiveQuickLogUserId();
  const library = userId ? getCachedQuickLogLibrary(userId) : null;
  return library ? library.filter((anime) => anime.score != null).length : 0;
}

/** A good moment happened: ask for a review if this member and device qualify. Safe to call often. */
export async function maybeAskForReview(now = Date.now()) {
  if (asking) return;
  const current = await readState(now);
  if (!mayAsk(current, ratedCount(), now)) return;
  asking = true;
  try {
    if (!(await StoreReview.isAvailableAsync())) return;
    // Recorded before asking: Play may show nothing, and the cooldown applies either way.
    writeState({ ...current, lastAskedAt: now });
    await new Promise((resolve) => setTimeout(resolve, ASK_DELAY_MS));
    if (Date.now() - lastPopupAt < POPUP_GAP_MS) return;
    await StoreReview.requestReview();
  } catch {
    // The review sheet is a courtesy; a failure never surfaces.
  } finally { asking = false; }
}

/** A rating just saved: a high one for a title is a good moment. */
export function noteRatingSaved(previousScore: number | null, score: number | null) {
  if (score != null && score >= 8 && score !== previousScore) void maybeAskForReview();
}
