export const BOARD_SORTS = ["Top this month", "Popular", "New"] as const;

// Device display choices: the first option is the default for a new installation.
export const PAGE_PREFERENCES = {
  episodeChatSort: ["Hot", "Recent", "Airing time"],
  episodeChatFollowed: [false, true],
  episodeShowSort: ["Hot this week", "Recent", "Airing"],
  episodePostSort: ["Top", "New"],
  communitySort: ["Top", "Latest"],
  communityFilter: ["all", "text", "list", "anime", "manga", "forum"],
  chartSort: ["Ranked", "Most rated", "Your ratings", "Persona"],
  seasonSort: ["Popular", "Rating", "New", "Persona"],
  momentSort: ["Top", "New"],
  rankingSort: BOARD_SORTS,
  reviewSort: BOARD_SORTS,
  profileRankingSort: ["Recent", "A to Z", "Most titles"],
  profileLibraryFilter: ["all", "watching", "completed", "planned", "on_hold", "dropped", "unassigned", "liked"],
  profileLibrarySort: ["Recently updated", "Title", "Rating"],
  librarySort: ["Recent", "Rating", "Title"],
  /** Library: each series as one poster with its overall rating, its seasons ranked inside. */
  librarySeries: [false, true],
  libraryKind: ["anime", "manga"],
  showPosterScores: [true, false],
  showPosterStatuses: [true, false],
  showUnratedSection: [true, false],
  /** Library: leave titles that aren't out yet out of Plan to Watch / Plan to Read. */
  hideUnreleasedPlanned: [false, true],
} as const;

export type PagePreferenceKey = keyof typeof PAGE_PREFERENCES;
export type PagePreferenceValue<K extends PagePreferenceKey> = typeof PAGE_PREFERENCES[K][number];
type Value = string | boolean;
type Storage = { getItem: (key: string) => Promise<string | null>; setItem: (key: string, value: string) => Promise<unknown> };
export const pagePreferenceStorageKey = (key: PagePreferenceKey) => `besto-page-preferences.v1:${key}`;

/** One shared copy per control, including when a screen is opened from several entry points. */
export function createPagePreferenceStore(storage: Storage) {
  const values = new Map<PagePreferenceKey, Value>();
  const changed = new Set<PagePreferenceKey>();
  const loads = new Map<PagePreferenceKey, Promise<void>>();
  const writes = new Map<PagePreferenceKey, Promise<unknown>>();
  const listeners = new Map<PagePreferenceKey, Set<() => void>>();
  const emit = (key: PagePreferenceKey) => listeners.get(key)?.forEach((listener) => listener());
  const valid = (key: PagePreferenceKey, value: unknown): value is Value => (PAGE_PREFERENCES[key] as readonly unknown[]).includes(value);
  const get = <K extends PagePreferenceKey>(key: K): PagePreferenceValue<K> => (values.get(key) ?? PAGE_PREFERENCES[key][0]) as PagePreferenceValue<K>;

  function load(key: PagePreferenceKey): Promise<void> {
    const existing = loads.get(key);
    if (existing) return existing;
    const pending = Promise.resolve().then(() => storage.getItem(pagePreferenceStorageKey(key))).then(async (raw) => {
      let value: unknown = raw == null ? null : JSON.parse(raw);
      // Keep the older Library score choice when upgrading to the app-wide poster control.
      if (raw == null && key === "showPosterScores") {
        const legacy = JSON.parse(await storage.getItem("besto-library-preferences.v1") ?? "null") as { showRatings?: boolean } | null;
        if (legacy?.showRatings === false) value = false;
      }
      // A choice made while disk is loading always wins over the older saved value.
      if (!changed.has(key) && valid(key, value) && value !== get(key)) { values.set(key, value); emit(key); }
    }).catch(() => undefined);
    loads.set(key, pending);
    return pending;
  }

  function set<K extends PagePreferenceKey>(key: K, next: PagePreferenceValue<K> | ((previous: PagePreferenceValue<K>) => PagePreferenceValue<K>)) {
    const value = typeof next === "function" ? next(get(key)) : next;
    if (!valid(key, value)) return;
    changed.add(key);
    const previous = get(key);
    values.set(key, value);
    if (previous !== value) emit(key);
    // Preserve tap order even if native storage writes finish at different speeds.
    const pending = (writes.get(key) ?? Promise.resolve()).then(() => storage.setItem(pagePreferenceStorageKey(key), JSON.stringify(value))).catch(() => undefined);
    writes.set(key, pending);
    return pending;
  }

  function subscribe(key: PagePreferenceKey, listener: () => void) {
    const group = listeners.get(key) ?? new Set();
    listeners.set(key, group);
    group.add(listener);
    void load(key);
    return () => { group.delete(listener); };
  }
  return { get, load, set, subscribe };
}
