import { useEffect, useState } from "react";
import { type Anime } from "../anime";
import { getCachedQuickLogLibrary, loadQuickLogLibrary, readCachedQuickLogLibrary, subscribeQuickLogChanges } from "../quick-log";
import { computeBestoProfile, type BestoProfile } from "./engine";

export * from "./engine";
export * from "./taxonomy";

/**
 * A member's Besto Type, worked out on the phone from their AniList library (engine.ts). Their own is recomputed
 * whenever their library changes; anyone else's is computed from their public AniList lists when their profile is
 * opened. Nothing is stored anywhere but memory.
 */
const profiles = new Map<string, { profile: BestoProfile; at: number; size: number }>();
const loads = new Map<string, Promise<BestoProfile | null>>();

export function getCachedBestoProfile(userId: string): BestoProfile | null {
  return profiles.get(userId)?.profile ?? null;
}

/** No network: what counts as typical is measured once, ahead of time (engine.ts TASTE_NORMS). */
export async function profileFromLibrary(library: Anime[]): Promise<BestoProfile> {
  return computeBestoProfile(library);
}

/** The member's Besto Profile (overall, anime, manga and traits), or null when their list cannot be read. */
export function loadBestoProfile(userId: string, options: { force?: boolean; own?: boolean } = {}): Promise<BestoProfile | null> {
  const known = profiles.get(userId);
  const held = getCachedQuickLogLibrary(userId);
  if (!options.force && known && (!held || held.length === known.size)) return Promise.resolve(known.profile);
  const running = loads.get(userId);
  if (running) return running;
  const load = (async () => {
    const library = held ?? (options.own ? await readCachedQuickLogLibrary(userId) : null) ?? await loadQuickLogLibrary(userId, { persist: options.own === true });
    const profile = await profileFromLibrary(library);
    profiles.set(userId, { profile, at: Date.now(), size: library.length });
    return profile;
  })().catch(() => null).finally(() => loads.delete(userId));
  loads.set(userId, load);
  return load;
}

export function forgetBestoProfiles() { profiles.clear(); loads.clear(); }

/** The Besto Profile for a member, kept current with their library. Undefined while loading. */
export function useBestoProfile(userId: string | null | undefined, own = false): BestoProfile | null | undefined {
  const [profile, setProfile] = useState<BestoProfile | null | undefined>(() => userId ? getCachedBestoProfile(userId) ?? undefined : null);
  useEffect(() => {
    if (!userId) { setProfile(null); return; }
    let active = true;
    const refresh = (force = false) => { void loadBestoProfile(userId, { force, own }).then((next) => { if (active) setProfile(next); }); };
    setProfile(getCachedBestoProfile(userId) ?? undefined);
    refresh();
    const stop = subscribeQuickLogChanges((changed) => { if (changed === userId) refresh(true); });
    return () => { active = false; stop(); };
  }, [userId, own]);
  return profile;
}

