import { invalidateFeeds } from "./feed-cache";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";
import { auth } from "./auth";

/**
 * Members the signed-in member has hidden. Their posts, replies and reviews are hidden across the app.
 *
 * AniList has no block list in its API, so this list is kept on this phone only: it hides people here and does
 * not stop them seeing your AniList profile or messaging you on AniList. Hiding someone also unfollows them.
 */
const storageKey = (userId: string) => `besto:hidden-users:${userId}`;
let blocked = new Set<string>();
let loadedFor: string | null = null;
let version = 0;
const listeners = new Set<() => void>();
function changed() { version++; for (const listener of listeners) listener(); }

async function save(userId: string) {
  await AsyncStorage.setItem(storageKey(userId), JSON.stringify([...blocked])).catch(() => undefined);
}

export async function readHiddenIds(userId: string) {
  const parsed: unknown = JSON.parse(await AsyncStorage.getItem(storageKey(userId)) ?? "[]");
  return new Set<string>(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
}

async function loadFor(userId: string | null) {
  if (userId === loadedFor) return;
  loadedFor = userId;
  blocked = new Set();
  changed();
  if (!userId) return;
  try {
    const ids = await readHiddenIds(userId);
    if (loadedFor === userId) { blocked = ids; changed(); }
  } catch { /* An unreadable list starts empty. */ }
}

export function isBlocked(userId: string | null | undefined): boolean {
  return Boolean(userId) && blocked.has(String(userId));
}

export function blockedUserIds(): string[] {
  return [...blocked];
}

async function viewer(): Promise<string | null> {
  const { data } = await auth.getSession();
  return data.session?.user.id ?? null;
}

/** Hides a member on this phone, and unfollows them on AniList if you follow them. */
export async function blockUser(targetId: string): Promise<void> {
  const me = await viewer();
  if (!me || me === targetId) return;
  await loadFor(me);
  blocked.add(targetId);
  changed();
  await save(me);
  const { setFollowing } = await import("./anilist/activity");
  await setFollowing(targetId, false).catch(() => undefined);
  invalidateFeeds();
}

export async function unblockUser(targetId: string): Promise<void> {
  const me = await viewer();
  if (!me) return;
  await loadFor(me);
  blocked.delete(targetId);
  changed();
  await save(me);
  invalidateFeeds();
}

let watchers = 0;
let authSubscription: { unsubscribe: () => void } | null = null;
function watchSignedInMember(): () => void {
  if (watchers++ === 0) {
    authSubscription = auth.onAuthStateChange((_event, session) => { void loadFor(session?.user.id ?? null); }).data.subscription;
  }
  return () => {
    if (--watchers > 0) return;
    authSubscription?.unsubscribe();
    authSubscription = null;
  };
}

/** Re-renders when the hidden list changes, and loads it for the signed-in member. */
export function useBlockedUsers() {
  useEffect(() => watchSignedInMember(), []);
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => version,
    () => version,
  );
}
