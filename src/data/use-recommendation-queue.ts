import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { fetchHomeRecommendations, readCachedHomeRecommendations, type HomeRecommendation, type RecommendationFilters } from "./home-feed";
import { paintSaved, receiveFresh } from "./recommendation-order";
import { useLibraryData } from "./app-data";

export const SEARCH_RECOMMENDATION_TARGET = 8;

/** Refill even an empty filtered grid once, without changing the poster layout or retrying forever. */
export function useRecommendationTopUp({ enabled, count, loading, error, filterKey, refresh }: {
  enabled: boolean; count: number; loading: boolean; error: string; filterKey: string;
  refresh: (options: { force: boolean; reconcile: boolean }) => Promise<unknown>;
}) {
  const attempted = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled || loading || error || count >= SEARCH_RECOMMENDATION_TARGET || attempted.current.has(filterKey)) return;
    attempted.current.add(filterKey);
    void refresh({ force: false, reconcile: true });
  }, [enabled, count, loading, error, filterKey, refresh]);
}

/** Search can resolve a pick immediately and refill later, keeping the other cards in place. */
export function useRecommendationQueue(filters?: RecommendationFilters) {
  const format = filters?.format, genre = filters?.genre;
  const { library } = useLibraryData();
  const libraryIds = useMemo(() => new Set(library.map((anime) => anime.id)), [library]);
  const latestLibraryIds = useRef(libraryIds);
  useEffect(() => { latestLibraryIds.current = libraryIds; }, [libraryIds]);
  const [items, setItems] = useState<HomeRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const resolvedIds = useRef(new Set<number>());
  const positions = useRef(new Map<number, number>());
  const serial = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; serial.current += 1; }; }, []);

  const refresh = useCallback(async (options: { force?: boolean; reconcile?: boolean } = {}) => {
    const request = ++serial.current;
    setLoading(true); setError("");
    try {
      const fresh = await fetchHomeRecommendations({ force: options.force, ...(format == null ? {} : { filters: { format, genre: genre ?? "" } }) });
      if (mounted.current && request === serial.current) {
        const excluded = new Set([...resolvedIds.current, ...latestLibraryIds.current]);
        // A visit or pull refresh reconciles with the server; in-place action refills keep
        // the queued cards stable even when their ranking changes.
        const freshIds = options.reconcile ? new Set(fresh.map((item) => item.anime.id)) : null;
        setItems((current) => receiveFresh(freshIds ? current.filter((item) => freshIds.has(item.anime.id)) : current, fresh, excluded));
        return true;
      }
      return false;
    } catch {
      if (mounted.current && request === serial.current) setError("Could not load more recommendations. Try again.");
      return false;
    } finally {
      if (mounted.current && request === serial.current) setLoading(false);
    }
  }, [format, genre]);

  useFocusEffect(useCallback(() => {
    let active = true;
    let fresh = false;
    const request = serial.current + 1;
    void readCachedHomeRecommendations().then((saved) => {
      if (active && !fresh && saved?.length && request === serial.current) setItems((current) => paintSaved(current, saved, new Set([...resolvedIds.current, ...latestLibraryIds.current])));
    }).catch(() => undefined);
    void refresh({ reconcile: true }).then((received) => { fresh = received; });
    return () => { active = false; };
  }, [refresh]));

  const resolve = useCallback((id: number) => {
    resolvedIds.current.add(id);
    setPendingCount((count) => count + 1);
    setItems((current) => {
      positions.current.set(id, current.findIndex((item) => item.anime.id === id));
      return current.filter((item) => item.anime.id !== id);
    });
  }, []);

  const commit = useCallback((remaining: number) => {
    setPendingCount((count) => Math.max(0, count - 1));
    if (remaining < SEARCH_RECOMMENDATION_TARGET) void refresh({ force: true });
  }, [refresh]);

  const restore = useCallback((pick: HomeRecommendation, failed = false) => {
    if (failed) setPendingCount((count) => Math.max(0, count - 1));
    resolvedIds.current.delete(pick.anime.id);
    setItems((current) => {
      if (current.some((item) => item.anime.id === pick.anime.id)) return current;
      const at = Math.max(0, positions.current.get(pick.anime.id) ?? 0);
      return [...current.slice(0, at), pick, ...current.slice(at)];
    });
  }, []);

  const visibleItems = useMemo(() => items.filter((item) => !libraryIds.has(item.anime.id)), [items, libraryIds]);
  return { items: visibleItems, loading, error, refresh, resolve, commit, restore, pendingCount };
}
