import { useCallback, useEffect, useState } from "react";
import { auth } from "./auth";
import { useLibraryData } from "./app-data";
import { loadBestoProfile } from "./besto-type";
import { getCachedQuickLogLibrary, loadQuickLogLibrary, readCachedQuickLogLibrary } from "./quick-log";
import { readSimilarScan, scanSimilarPeople, similarScanFresh, SIMILAR_MIN_SHARED, SIMILAR_SHOWN, type SimilarPerson, type SimilarProgress, type SimilarScan } from "./similar-people";

/**
 * One scan per member at a time, kept outside any screen: switching Search tabs or leaving Search does not restart
 * it, and a screen that opens mid-scan picks up its progress.
 */
const runs = new Map<string, Promise<SimilarScan | null>>();
const progressOf = new Map<string, SimilarProgress>();
const listeners = new Set<(userId: string) => void>();
const emit = (userId: string) => listeners.forEach((listener) => listener(userId));

function startScan(userId: string): Promise<SimilarScan | null> {
  const running = runs.get(userId);
  if (running) return running;
  const run = (async () => {
    const myTitles = getCachedQuickLogLibrary(userId) ?? await readCachedQuickLogLibrary(userId) ?? await loadQuickLogLibrary(userId, { persist: true });
    // Too few ratings for any match to clear SIMILAR_MIN_SHARED: nothing to look for yet.
    if (myTitles.filter((title) => (title.score ?? 0) > 0).length < SIMILAR_MIN_SHARED) return { people: [], checked: [], at: 0 };
    const profile = await loadBestoProfile(userId, { own: true });
    const myType = profile && profile.overall.confidence !== "none" ? profile.overall : null;
    return scanSimilarPeople({ userId, myTitles, myType, onProgress: (progress) => { progressOf.set(userId, progress); emit(userId); } });
  })().catch(() => null).finally(() => { runs.delete(userId); progressOf.delete(userId); emit(userId); });
  runs.set(userId, run);
  emit(userId);
  return run;
}

export type SimilarPeopleState = {
  people: SimilarPerson[];
  /** True once a finished scan (saved or just run) has answered; until then an empty list claims nothing. */
  known: boolean;
  scanning: boolean;
  checked: number;
  total: number;
  /** null while the session is being read. */
  signedIn: boolean | null;
  /** The member has rated too few titles for any match to mean something. */
  needsRatings: boolean;
  /** The latest scan could not run (offline, AniList down). */
  failed: boolean;
};

const EMPTY: Omit<SimilarPeopleState, "signedIn" | "needsRatings"> = { people: [], known: false, scanning: false, checked: 0, total: 0, failed: false };

/** People like you for Search's Users tab: the saved matches at once, and a scan when they are missing or old. */
export function useSimilarPeople(enabled: boolean): SimilarPeopleState & { refresh: () => Promise<void> } {
  const { library } = useLibraryData();
  const rated = library.filter((title) => (title.score ?? 0) > 0).length;
  const needsRatings = library.length > 0 && rated < SIMILAR_MIN_SHARED;
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    if (!enabled || userId !== undefined) return;
    let active = true;
    void auth.getSession().then(({ data }) => { if (active) setUserId(data.session?.user.id ?? null); }).catch(() => { if (active) setUserId(null); });
    return () => { active = false; };
  }, [enabled, userId]);

  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    const fromSaved = (scan: SimilarScan | null, failed = false) => {
      if (!active) return;
      setState({ ...EMPTY, people: (scan?.people ?? []).slice(0, SIMILAR_SHOWN), known: true, failed });
    };
    const sync = (changed: string) => {
      if (!active || changed !== userId) return;
      const progress = progressOf.get(userId);
      if (runs.has(userId)) {
        setState((current) => ({ ...current, scanning: true, failed: false, people: progress?.people.length ? progress.people : current.people,
          checked: progress?.checked ?? 0, total: progress?.total ?? 0 }));
      } else {
        void readSimilarScan(userId).then((scan) => fromSaved(scan)).catch(() => fromSaved(null, true));
      }
    };
    listeners.add(sync);
    void readSimilarScan(userId).catch(() => null).then((scan) => {
      if (!active) return;
      if (runs.has(userId)) { sync(userId); return; }
      if (scan) fromSaved(scan);
      if (!similarScanFresh(scan) && !needsRatings) {
        void startScan(userId).then((result) => { if (active && !result) setState((current) => ({ ...current, known: true, failed: true })); });
      } else if (!scan) fromSaved(null);
    });
    return () => { active = false; listeners.delete(sync); };
  }, [enabled, userId, needsRatings]);

  const refresh = useCallback(async () => {
    if (!userId || needsRatings) return;
    const result = await startScan(userId);
    if (!result) setState((current) => ({ ...current, known: true, failed: true }));
  }, [userId, needsRatings]);

  return { ...state, signedIn: userId === undefined ? null : Boolean(userId), needsRatings, refresh };
}
