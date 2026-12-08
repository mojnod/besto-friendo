import { useSyncExternalStore } from "react";

/**
 * The unread notification count behind the bell, shared by every screen that shows it. The inbox sets it when
 * it marks notifications read, so Home does not have to ask the server again on the way back from the inbox.
 */
export const UNREAD_FRESH_MS = 60_000;

let count = 0;
let countedAt = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function setUnreadNotificationCount(next: number) {
  const value = Math.max(0, Math.floor(next) || 0);
  const changed = value !== count;
  count = value;
  countedAt = Date.now();
  if (changed) emit();
}

export function getUnreadNotificationCount(): number {
  return count;
}

/** Whether the count was set recently enough to show without asking the server again. */
export function unreadCountIsFresh(now = Date.now(), maxAgeMs = UNREAD_FRESH_MS): boolean {
  return countedAt > 0 && now - countedAt < maxAgeMs;
}

/** Sign-out: nobody's count is left behind. */
export function forgetUnreadNotificationCount() {
  const changed = count !== 0;
  count = 0;
  countedAt = 0;
  if (changed) emit();
}

// Screens showing the bell count again when asked: a notification arrived, so the held count is out of date.
const recountListeners = new Set<() => void>();
export function requestUnreadRecount() {
  countedAt = 0;
  recountListeners.forEach((listener) => listener());
}
export function subscribeUnreadRecount(listener: () => void): () => void {
  recountListeners.add(listener);
  return () => { recountListeners.delete(listener); };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useUnreadNotificationCount(): number {
  return useSyncExternalStore(subscribe, () => count, () => 0);
}
