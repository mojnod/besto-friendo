import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "./auth";
import { useLibraryData } from "./app-data";
import { loadBestoProfile } from "./besto-type";
import { getCachedQuickLogLibrary, loadQuickLogLibrary, readCachedQuickLogLibrary } from "./quick-log";
import { readSimilarScan, scanSimilarPeople, similarScanFresh, SIMILAR_MIN_SHARED, SIMILAR_SHOWN, type SimilarPerson, type SimilarProgress, type SimilarScan } from "./similar-people";

// A scan is shared by the visible Users panes. Leaving the last one stops it and saves partial results.
const runs = new Map<string, { controller: AbortController; promise: Promise<SimilarScan | null> }>();
const viewers = new Map<string, number>();
const progressOf = new Map<string, SimilarProgress>();
const failedOf = new Set<string>();
const listeners = new Set<(userId: string) => void>();
const emit = (userId: string) => listeners.forEach((listener) => listener(userId));

function countRated(titles: readonly { score: number | null }[]): number {
  let count = 0;
  for (const title of titles) if ((title.score ?? 0) > 0) count++;
  return count;
}

function startScan(userId: string): Promise<SimilarScan | null> {
  const running = runs.get(userId);
  if (!viewers.has(userId)) return Promise.resolve(null);
  if (running) return running.controller.signal.aborted ? running.promise.then(() => startScan(userId)) : running.promise;
  failedOf.delete(userId);
  const controller = new AbortController();
  const { signal } = controller;
  const run = (async () => {
    const myTitles = getCachedQuickLogLibrary(userId) ?? await readCachedQuickLogLibrary(userId) ?? await loadQuickLogLibrary(userId, { persist: true, priority: "background" });
    // Too few ratings for any match to clear SIMILAR_MIN_SHARED: nothing to look for yet.
    if (signal.aborted || countRated(myTitles) < SIMILAR_MIN_SHARED) return { people: [], checked: [], at: 0 };
    const profile = await loadBestoProfile(userId, { own: true });
    const myType = profile && profile.overall.confidence !== "none" ? profile.overall : null;
    if (signal.aborted) return null;
    return scanSimilarPeople({ userId, myTitles, myType, signal, onProgress: (progress) => { progressOf.set(userId, progress); emit(userId); } });
  })().catch(() => { failedOf.add(userId); return null; }).finally(() => { runs.delete(userId); progressOf.delete(userId); emit(userId); });
  runs.set(userId, { controller, promise: run });
  emit(userId);
  return run;
}

export type SimilarPeopleState = {
  people: SimilarPerson[];
  /** True once a saved scan (or empty state) has been read from the device. */
  known: boolean;
  scanning: boolean;
  /** True when the saved scan is missing, incomplete, or older than SIMILAR_FRESH_MS. */
  needsScan: boolean;
  checked: number;
  total: number;
  /** null while the session is being read. */
  signedIn: boolean | null;
  /** The member has rated too few titles for any match to mean something. */
  needsRatings: boolean;
  /** The latest scan could not run (offline, AniList down). */
  failed: boolean;
};

const EMPTY: Omit<SimilarPeopleState, "signedIn" | "needsRatings"> = { people: [], known: false, scanning: false, needsScan: false, checked: 0, total: 0, failed: false };

/** People like you for Search's Users tab: saved matches are shown at once; scanning waits for the member's tap. */
export function useSimilarPeople(enabled: boolean): SimilarPeopleState & { refresh: () => Promise<void> } {
  const { library } = useLibraryData();
  const rated = useMemo(() => countRated(library), [library]);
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
    viewers.set(userId, (viewers.get(userId) ?? 0) + 1);
    const fromSaved = (scan: SimilarScan | null, failed = false) => {
      if (!active) return;
      setState({ ...EMPTY, people: (scan?.people ?? []).slice(0, SIMILAR_SHOWN), known: true, needsScan: !similarScanFresh(scan), failed });
    };
    const sync = (changed: string) => {
      if (!active || changed !== userId) return;
      const progress = progressOf.get(userId);
      if (runs.has(userId)) {
        setState((current) => ({ ...current, scanning: true, failed: false, people: progress?.people.length ? progress.people : current.people,
          checked: progress?.checked ?? 0, total: progress?.total ?? 0 }));
      } else {
        void readSimilarScan(userId).then((scan) => fromSaved(scan, failedOf.has(userId))).catch(() => fromSaved(null, true));
      }
    };
    listeners.add(sync);
    void readSimilarScan(userId).catch(() => null).then((scan) => {
      if (!active) return;
      if (runs.has(userId) && !runs.get(userId)?.controller.signal.aborted) { sync(userId); return; }
      fromSaved(scan);
    });
    return () => {
      active = false;
      listeners.delete(sync);
      const count = viewers.get(userId) ?? 0;
      if (count > 1) viewers.set(userId, count - 1);
      else { viewers.delete(userId); runs.get(userId)?.controller.abort(); }
    };
  }, [enabled, userId]);

  const refresh = useCallback(async () => {
    if (!enabled || !userId || needsRatings) return;
    const result = await startScan(userId);
    if (!result) setState((current) => ({ ...current, known: true, failed: true, needsScan: true }));
  }, [enabled, userId, needsRatings]);

  return { ...state, needsScan: !needsRatings && state.needsScan, signedIn: userId === undefined ? null : Boolean(userId), needsRatings, refresh };
}
