import { useEffect, useState } from "react";
import { type Anime } from "../anime";
import { removeDeviceCache } from "../device-cache";
import { createKeyedCache } from "../keyed-cache";
import { getCachedQuickLogLibrary, loadQuickLogLibrary, readCachedQuickLogLibrary, subscribeQuickLogChanges } from "../quick-log";
import { onSessionChange } from "../session";
import { computeBestoProfile, type BestoProfile } from "./engine";
import { loadSeriesRelations, readSavedSeriesRelations, seriesKeys } from "../series";

export * from "./engine";
export * from "./taxonomy";

/**
 * A member's Besto Type, worked out on the phone from their AniList library (engine.ts). Their own is recomputed
 * whenever their library changes; anyone else's is computed from their public AniList lists when their profile is
 * opened. Computed profiles are persisted in the device cache for 30 minutes and cleared on sign-out.
 */
const PROFILE_FRESH_MS = 30 * 60_000;
const profileCache = createKeyedCache<BestoProfile>({
  name: "besto-profile",
  version: 3,
  ttlMs: PROFILE_FRESH_MS,
  maxEntries: 12,
  persist: true,
});
const loads = new Map<string, Promise<BestoProfile | null>>();
const loadRevisions = new Map<string, number>();
const computedFromLibrary = new Map<string, readonly Anime[]>();
const staleUsers = new Set<string>();
const revisions = new Map<string, number>();
let sessionGeneration = 0;

function markProfileStale(userId: string) {
  computedFromLibrary.delete(userId);
  if (profileCache.peek(userId)) profileCache.invalidate(userId);
  else {
    staleUsers.add(userId);
    removeDeviceCache(`besto-profile:${userId}`);
  }
}

subscribeQuickLogChanges((userId) => {
  revisions.set(userId, (revisions.get(userId) ?? 0) + 1);
  markProfileStale(userId);
});

let activeSessionUserId: string | null = null;
onSessionChange((event, session) => {
  const nextId = session?.user.id ?? null;
  if (event === "SIGNED_OUT" || (activeSessionUserId && nextId !== activeSessionUserId)) {
    sessionGeneration++;
    forgetBestoProfiles();
  }
  activeSessionUserId = nextId;
});

export function getCachedBestoProfile(userId: string): BestoProfile | null {
  return profileCache.peek(userId)?.value ?? null;
}

/** No network: what counts as typical is measured once, ahead of time (engine.ts TASTE_NORMS). */
export async function profileFromLibrary(library: Anime[], own = false): Promise<BestoProfile> {
  // Seasons of one series share their weight (engine.ts seriesShares), matched by AniList's sequel relations where
  // the phone has them. Only the member's own list asks AniList for missing ones (in the background, for next time);
  // other members' lists use what is saved plus names, so opening a profile never reads a whole list's relations.
  const relations = await (readSavedSeriesRelations?.() ?? Promise.resolve(new Map()));
  if (own) {
    const listed = library.filter((anime) => anime.score != null || (anime.status != null && anime.status !== "planned")).map((anime) => anime.id);
    void loadSeriesRelations?.(listed)?.catch(() => undefined);
  }
  const keys = seriesKeys ? seriesKeys(library, relations) : new Map<number, string>();
  return computeBestoProfile(library.map((anime) => keys.has(anime.id) ? { ...anime, series: keys.get(anime.id) } : anime));
}

/** The member's Besto Profile (overall, anime, manga and traits), or null when their list cannot be read. */
export function loadBestoProfile(userId: string, options: { force?: boolean; own?: boolean } = {}): Promise<BestoProfile | null> {
  const held = getCachedQuickLogLibrary(userId);
  const knownLib = computedFromLibrary.get(userId);
  const libraryChanged = Boolean(held && knownLib && held !== knownLib);
  const mustRecompute = Boolean(options.force || staleUsers.has(userId) || libraryChanged);

  if (!mustRecompute) {
    const peeked = profileCache.peek(userId);
    if (peeked && profileCache.isFresh(peeked)) {
      if (held && !knownLib) computedFromLibrary.set(userId, held);
      return Promise.resolve(peeked.value);
    }
  } else {
    markProfileStale(userId);
  }

  const startRevision = revisions.get(userId) ?? 0;
  const running = loads.get(userId);
  if (running && !options.force && loadRevisions.get(userId) === startRevision) return running;

  const session = sessionGeneration;
  const load = (async () => {
    let fallback: BestoProfile | null = null;
    if (!mustRecompute) {
      const entry = await profileCache.read(userId).catch(() => null);
      if (session !== sessionGeneration) return null;
      if (entry) {
        fallback = entry.value;
        if (!staleUsers.has(userId) && (revisions.get(userId) ?? 0) === startRevision && profileCache.isFresh(entry)) {
          if (held) computedFromLibrary.set(userId, held);
          return entry.value;
        }
      }
    }
    try {
      const library = getCachedQuickLogLibrary(userId)
        ?? (options.own ? await readCachedQuickLogLibrary(userId) : null)
        ?? await loadQuickLogLibrary(userId, { persist: options.own === true });
      if (session !== sessionGeneration) return null;
      const effectiveLibrary = getCachedQuickLogLibrary(userId) ?? library;
      const profile = await profileFromLibrary(effectiveLibrary, options.own === true);
      if (session !== sessionGeneration) return null;
      if ((revisions.get(userId) ?? 0) === startRevision) {
        staleUsers.delete(userId);
        computedFromLibrary.set(userId, effectiveLibrary);
        profileCache.write(userId, profile);
      }
      return profile;
    } catch {
      return fallback;
    }
  })().catch(() => null).finally(() => {
    if (loads.get(userId) === load) {
      loads.delete(userId);
      loadRevisions.delete(userId);
    }
  });
  loads.set(userId, load);
  loadRevisions.set(userId, startRevision);
  return load;
}

export function forgetBestoProfiles() {
  profileCache.forget();
  loads.clear();
  loadRevisions.clear();
  computedFromLibrary.clear();
  staleUsers.clear();
  revisions.clear();
}

/** The Besto Profile for a member, kept current with their library. Undefined while loading. */
export function useBestoProfile(userId: string | null | undefined, own = false): BestoProfile | null | undefined {
  const entry = profileCache.useEntry(userId ?? null);
  const [resolved, setResolved] = useState<{ userId: string; value: BestoProfile | null } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const refresh = (force = false) => {
      void loadBestoProfile(userId, { force, own }).then((next) => {
        if (active) setResolved({ userId, value: next });
      });
    };
    refresh();
    const stop = subscribeQuickLogChanges((changed) => { if (changed === userId) refresh(true); });
    return () => { active = false; stop(); };
  }, [userId, own]);
  if (!userId) return null;
  if (entry) return entry.value;
  return resolved?.userId === userId ? resolved.value : undefined;
}

