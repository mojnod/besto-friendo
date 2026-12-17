import { useStrings } from "../data/languages";
import { PullToRefresh } from "../components/pull-to-refresh";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Gesture, GestureDetector, type GestureType } from "react-native-gesture-handler";
import Reanimated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { CoverImage } from "../components/cover-image";
import { MyTitleOverlay } from "../components/my-title-tag";
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { matchesAnimeFormat, type Anime } from "../data/anime";
import { filterBrowseItems } from "../data/discovery";
import { useLibraryData, useCatalogData } from "../data/app-data";
import { fetchPublicAnimeCatalog, type HomeRecommendation } from "../data/home-feed";
import { SEARCH_RECOMMENDATION_TARGET, useRecommendationQueue, useRecommendationTopUp } from "../data/use-recommendation-queue";
import { useSimilarPeople } from "../data/use-similar-people";
import { searchPeople, searchStudios, type SearchPerson, type StudioSearchItem } from "../data/search";
import { FilterMenu, IconButton, usePosterGrid } from "../components/app-ui";
import { DirectoryRowsSkeleton, PeopleSkeleton, PosterGridSkeleton } from "../components/home-skeletons";
import { SwipeTabs } from "../components/swipe-tabs";
import { usePosterQuickAction } from "../components/poster-quick-actions";
import { RecommendationPopup } from "../components/recommendation-rail";
import { Button, Icon, InlineButton, useUI } from "../design/ui";
import { CHROME_HEADER_HEIGHT, CHROME_STACK_HEIGHT, ChromeFrame, ChromePageViewport, useChromeScroll, useChromeTopInset, useRegisterScrollToTop, useScrollChromeState } from "../design/scroll-chrome";
import { MemberRow } from "../components/member-row";
import { fetchChartAnime } from "../data/explore-boards";
import { dragLockHandlers } from "../design/drag-lock";
import { ANIME_FORMATS, ANY, BROWSE_SORTS, COUNTRIES, MANGA_FORMATS, SEASONS, SOURCES, STATUSES, activeFilterCount, browseTitles, browseYears, defaultBrowseFilters, loadBrowseVocabulary, type BrowseFilters, type BrowseSort } from "../data/browse";
import { messageOf } from "../data/error-message";
import { clearRecentSearches, defaultSearchPreferences, forgetSearch, loadRecentSearches, loadSearchPreferences, rememberSearch } from "../data/search-preferences";

import { catalogFailureMessage, indexSearchCatalog, matchesCatalogTerm, shufflePopularTitles } from "../data/catalog-search";

const SEARCH_TABS = ["Anime", "Manga", "Users", "Studios"] as const;
type SearchTab = typeof SEARCH_TABS[number];
type SearchRow = { key: string; render: () => ReactNode; gap: number };

/** The Studios tab's own format filter, over the catalog on the phone. Anime and Manga use AniList's filters (browse.ts). */
const SEARCH_FORMATS = ["All", "Shows", "Movies", "Specials"];
const SEARCH_LABELS: Record<SearchTab, string> = {
  Anime: "Search anime",
  Manga: "Search manga",
  Users: "Search AniList users",
  Studios: "Search studios",
};
/** Tabs whose typed search goes to AniList's user or studio search. Anime and Manga search through AniList's media filters. */
const remoteTab = (tab: SearchTab) => tab === "Users" || tab === "Studios";
type BrowseKind = "anime" | "manga";
type BrowseResults = { key: string; items: Anime[]; hasMore: boolean; page: number };

export default function Search() {
  const t = useStrings();
  const { c, s } = useUI();
  const { catalog, catalogLoading, catalogError } = useCatalogData();
  const insets = useSafeAreaInsets();
  const behindStatusBar = useChromeTopInset();
  const { columns, width: posterWidth } = usePosterGrid(4);
  const params = useLocalSearchParams<{ q?: string; focus?: string; mode?: string; kind?: string; genre?: string; tag?: string }>();
  const libraryMode = params.mode === "library";
  const input = useRef<TextInput>(null);
  const autoFocused = useRef(false);
  const focusRequested = params.focus === "1";
  // Focus as soon as the mounted screen is focused; returning from a result keeps the keyboard dismissed.
  useFocusEffect(useCallback(() => {
    if (!focusRequested || autoFocused.current || !input.current) return;
    autoFocused.current = true;
    input.current.focus();
  }, [focusRequested]));
  const [query, setQuery] = useState(params.q ?? "");
  const [scope, setScope] = useState<SearchTab>(params.kind === "manga" && params.mode !== "library" ? "Manga" : "Anime");
  // AniList's filters for each tab, kept apart so switching tabs keeps each one's choices. A genre or tag link opens with it set.
  const [browse, setBrowse] = useState<Record<BrowseKind, BrowseFilters>>(() => {
    const linked = params.kind === "manga" && params.mode !== "library" ? "manga" : "anime";
    const filters = { anime: defaultBrowseFilters("anime"), manga: defaultBrowseFilters("manga") };
    filters[linked] = { ...filters[linked], genre: params.genre || ANY, tag: params.tag || ANY };
    return filters;
  });
  const [vocab, setVocab] = useState<{ genres: string[]; tags: string[] } | null>(null);
  const [browseResults, setBrowseResults] = useState<BrowseResults | null>(null);
  const [browseError, setBrowseError] = useState<{ key: string; message: string } | null>(null);
  const [browsePageError, setBrowsePageError] = useState<{ key: string; message: string } | null>(null);
  const [browseLoadingMore, setBrowseLoadingMore] = useState(false);
  const browseFetched = useRef<string | null>(null);
  const browseLoadingFor = useRef<string | null>(null);
  const browseForce = useRef(-1);
  // Its own scroll position for the pull to refresh: Search is a screen outside the tabs.
  const pullOffset = useSharedValue(0);
  const headerHeight = libraryMode ? CHROME_HEADER_HEIGHT : CHROME_STACK_HEIGHT;
  const onScroll = useChromeScroll(undefined, scope, true, pullOffset, headerHeight);
  const searchScrollRefs = {
    Anime: useRef<FlatList<SearchRow>>(null),
    Manga: useRef<FlatList<SearchRow>>(null),
    Users: useRef<FlatList<SearchRow>>(null),
    Studios: useRef<FlatList<SearchRow>>(null),
  };
  useRegisterScrollToTop(() => searchScrollRefs[scope].current?.scrollToOffset({ offset: 0, animated: true }));
  const [genre, setGenre] = useState("");
  const [format, setFormat] = useState("All");
  const [selectedStudio, setSelectedStudio] = useState("");
  const focused = useIsFocused();
  const similar = useSimilarPeople(focused && scope === "Users" && !query.trim());
  const { items: recommendations, loading: recommendationsLoading, error: recommendationsError, refresh: refreshRecommendations, resolve: resolveRecommendation, commit: commitRecommendation, restore: restoreRecommendation, pendingCount } = useRecommendationQueue({ format: "All", genre: "" });
  // A For You poster opens its recommendation card, with the same actions as on Home.
  const [openPick, setOpenPick] = useState<HomeRecommendation | null>(null);
  const openRecommendation = useCallback((anime: Anime) => setOpenPick(recommendations.find((item) => item.anime.id === anime.id) ?? null), [recommendations]);
  const [refreshedCatalog, setRefreshedCatalog] = useState<Anime[] | null>(null);
  const [refreshCatalogError, setRefreshCatalogError] = useState(false);
  const [people, setPeople] = useState<SearchPerson[]>([]);
  const [remoteStudios, setRemoteStudios] = useState<StudioSearchItem[]>([]);
  const [socialKey, setSocialKey] = useState("");
  const [socialLoading, setSocialLoading] = useState(false);
  const [socialLoadingMore, setSocialLoadingMore] = useState(false);
  const [socialHasMore, setSocialHasMore] = useState(false);
  const [socialError, setSocialError] = useState("");
  const [socialPageError, setSocialPageError] = useState("");
  const [visibleCount, setVisibleCount] = useState(48);
  // Before a search, Manga shows AniList's most popular manga.
  const [popularManga, setPopularManga] = useState<Anime[] | null>(null);
  const loadingPageFor = useRef<number | null>(null);
  const searchGeneration = useRef(0);
  const catalogRequest = useRef<AbortController | null>(null);
  const socialPage = useRef(1);
  const lastFetchedSearch = useRef<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [showTitles, setShowTitles] = useState(defaultSearchPreferences.showTitles);
  const [refreshing, setRefreshing] = useState(false);
  // Restart the AniList search for the same words after refresh or retry.
  const [refreshKey, setRefreshKey] = useState(0);
  const requestedTitleRefresh = useRef<{ scope: SearchTab; term: string; key: number } | null>(null);
  const [popularSeed, setPopularSeed] = useState(() => Math.floor(Math.random() * 4294967296));
  useEffect(() => { void loadRecentSearches().then(setRecent); }, []);
  // Read on every visit: the titles switch lives in Settings, and may have changed since.
  useFocusEffect(useCallback(() => {
    let active = true;
    void loadSearchPreferences().then((preferences) => { if (active) setShowTitles(preferences.showTitles); });
    return () => { active = false; };
  }, []));
  /** A search counts as made when it is submitted or a result is opened, not on every keystroke. */
  const remember = useCallback(() => {
    if (query.trim().length < 2) return;
    void rememberSearch(query).then(setRecent);
  }, [query]);
  const term = query.trim().toLowerCase();
  const titleTerm = useDeferredValue(term);
  const activeSocialKey = `${scope}:${refreshKey}:${term}`;
  const visiblePeople = socialKey === activeSocialKey ? people : [];
  const visibleRemoteStudios = useMemo(() => socialKey === activeSocialKey ? remoteStudios : [], [socialKey, activeSocialKey, remoteStudios]);
  const visibleSocialError = socialKey === activeSocialKey ? socialError : "";
  const visibleSocialPageError = socialKey === activeSocialKey ? socialPageError : "";
  const visibleSocialLoading = Boolean(term) && remoteTab(scope) && (socialKey !== activeSocialKey || socialLoading);

  const fullCatalog = refreshedCatalog ?? catalog;
  const searchCatalogLoading = !refreshedCatalog && catalogLoading;
  const catalogIndex = useMemo(() => indexSearchCatalog(fullCatalog), [fullCatalog]);
  const popularMix = useMemo(() => shufflePopularTitles(catalogIndex.popular, popularSeed), [catalogIndex, popularSeed]);
  const hasCatalogError = refreshCatalogError || (!refreshedCatalog && Boolean(catalogError));
  const catalogFailure = hasCatalogError ? catalogFailureMessage(fullCatalog.length > 0) : "";
  const titleScope = scope === "Anime" || scope === "Studios";
  const genres = useMemo(() => [...new Set(fullCatalog.flatMap((anime) => anime.genres))].sort(), [fullCatalog]);
  const formatFiltered = useMemo(() => titleScope ? fullCatalog.filter((anime) => matchesAnimeFormat(anime.type, format)) : [], [fullCatalog, format, titleScope]);
  const genreFiltered = useMemo(() => genre ? formatFiltered.filter((anime) => anime.genres.includes(genre)) : formatFiltered, [formatFiltered, genre]);
  // Anime and Manga: with words typed or any filter set, AniList's media search with every filter (the same query
  // anilist.co/search makes); with neither, For You and the popular titles.
  const titleTab = scope === "Anime" || scope === "Manga";
  const browseKind: BrowseKind = scope === "Manga" ? "manga" : "anime";
  const browseFilters = browse[browseKind];
  const filtersSet = activeFilterCount(browseFilters);
  const browsing = titleTab && (Boolean(term) || filtersSet > 0);
  const browseQuery = useMemo(() => ({ ...browseFilters, search: term }), [browseFilters, term]);
  const browseKey = `${refreshKey}:${JSON.stringify(browseQuery)}`;
  const browseCurrent = browsing && browseResults?.key === browseKey ? browseResults : null;
  const { library, libraryUserId } = useLibraryData();
  const visibleResults = useMemo(() => filterBrowseItems(browseCurrent?.items ?? [], library, browseFilters), [browseCurrent, library, browseFilters]);
  const browseFailure = browsing && !browseCurrent && browseError?.key === browseKey ? browseError.message : "";
  const browseMoreFailure = browseCurrent && browsePageError?.key === browseKey ? browsePageError.message : "";
  // While AniList answers a plain typed search, the matches from the catalog on the phone.
  const localTitleResults = useMemo(() => scope === "Anime" && titleTerm ? fullCatalog.filter((anime) => matchesCatalogTerm(catalogIndex, anime, titleTerm)) : [], [fullCatalog, catalogIndex, titleTerm, scope]);
  const recommendationPool = useMemo(() => {
    if (scope !== "Anime" && scope !== "Manga") return [];
    // The Manga tab shows the manga picks and has no format or genre filter; the Anime tab shows the rest.
    // For You shows before any search or filter, so it holds every format.
    return recommendations.map((item) => item.anime).filter((anime) => scope === "Manga" ? anime.kind === "manga" : anime.kind !== "manga");
  }, [recommendations, scope]);
  const recommendationsForView = useMemo(() => recommendationPool.slice(0, SEARCH_RECOMMENDATION_TARGET), [recommendationPool]);
  useRecommendationTopUp({ enabled: focused && (scope === "Anime" || scope === "Manga") && !term && pendingCount === 0,
    count: recommendationsForView.length, loading: recommendationsLoading, error: recommendationsError,
    filterKey: scope === "Manga" ? "Manga" : "Anime", refresh: refreshRecommendations });
  const popularTitles = useMemo(() => {
    if (scope !== "Anime" || browsing) return [];
    const recommendationIds = new Set(recommendationsForView.map((anime) => anime.id));
    return popularMix.filter((anime) => !recommendationIds.has(anime.id));
  }, [recommendationsForView, popularMix, browsing, scope]);
  const visiblePopularTitles = popularTitles.slice(0, visibleCount);
  const studios = useMemo(() => {
    if (scope !== "Studios") return [];
    const titleIds = new Map<string, Set<number>>();
    fullCatalog.forEach((anime) => {
      if (!matchesAnimeFormat(anime.type, format) || (genre && !anime.genres.includes(genre))) return;
      (anime.studios ?? []).forEach((studio) => {
        if (!studio) return;
        if (!titleIds.has(studio)) titleIds.set(studio, new Set());
        titleIds.get(studio)!.add(anime.id);
      });
    });
    return [...titleIds].map(([name, ids]) => ({ name, count: ids.size }))
      .filter((studio) => !titleTerm || studio.name.toLowerCase().includes(titleTerm))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [fullCatalog, genre, format, titleTerm, scope]);
  const studioTitles = useMemo(() => scope === "Studios" && selectedStudio ? genreFiltered.filter((anime) => anime.studios?.includes(selectedStudio)) : [], [genreFiltered, selectedStudio, scope]);
  const visibleStudios = studios.slice(0, visibleCount);
  const visibleStudioTitles = studioTitles.slice(0, visibleCount);

  useEffect(() => () => { catalogRequest.current?.abort(); }, []);

  // AniList's genres and tags for the Genre and Tag filters, kept on the phone for two weeks.
  useEffect(() => {
    if (!titleTab || vocab) return;
    let active = true;
    void loadBrowseVocabulary().then((value) => { if (active) setVocab(value); }, () => undefined);
    return () => { active = false; };
  }, [titleTab, vocab]);

  // The first page of AniList's results, after a pause in typing: its limit is 30 requests a minute.
  useEffect(() => {
    if (!browsing || !focused || browseFetched.current === browseKey) return;
    const controller = new AbortController();
    const key = browseKey;
    const force = browseForce.current === refreshKey;
    const timer = setTimeout(() => {
      browseTitles(browseQuery, 1, controller.signal, force).then((page) => {
        if (controller.signal.aborted) return;
        browseFetched.current = key;
        setBrowseResults({ key, items: page.items, hasMore: page.hasMore, page: 1 });
        setBrowseError(null);
      }, (cause) => {
        if (!controller.signal.aborted) setBrowseError({ key, message: messageOf(cause, "AniList search is unavailable right now.") });
      });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [browsing, focused, browseKey, browseQuery, refreshKey]);

  async function loadMoreBrowse(retry: boolean) {
    const current = browseCurrent;
    const key = browseKey;
    if (!current?.hasMore || browseLoadingFor.current === key || (browseMoreFailure && !retry)) return;
    browseLoadingFor.current = key;
    setBrowseLoadingMore(true);
    setBrowsePageError(null);
    try {
      const next = await browseTitles(browseQuery, current.page + 1);
      setBrowseResults((value) => value && value.key === key ? { key, items: [...value.items, ...next.items.filter((item) => !value.items.some((old) => old.id === item.id))], hasMore: next.hasMore, page: value.page + 1 } : value);
    } catch (cause) {
      setBrowsePageError({ key, message: messageOf(cause, "More results could not be loaded.") });
    } finally {
      if (browseLoadingFor.current === key) browseLoadingFor.current = null;
      setBrowseLoadingMore(false);
    }
  }

  useEffect(() => {
    searchGeneration.current += 1;
    const reset = setTimeout(() => {
      setSocialLoadingMore(false);
      setVisibleCount(48);
    }, 0);
    return () => clearTimeout(reset);
  }, [activeSocialKey, genre, format, selectedStudio, scope, refreshKey]);

  useEffect(() => {
    if (!term || !remoteTab(scope)) {
      lastFetchedSearch.current = null;
      return;
    }
    const searchCacheKey = `${activeSocialKey}:${refreshKey}`;
    if (!focused || lastFetchedSearch.current === searchCacheKey) return;
    let active = true;
    const controller = new AbortController();
    // A pause in typing before asking AniList: its limit is 30 requests a minute.
    const timer = setTimeout(() => {
      lastFetchedSearch.current = null;
      setSocialKey(activeSocialKey);
      setPeople([]); setRemoteStudios([]); setSocialError(""); setSocialPageError("");
      socialPage.current = 1;
      setSocialLoading(true); setSocialHasMore(false);
      const refresh = requestedTitleRefresh.current;
      const forceTitleSearch = Boolean(refresh && refresh.scope === scope && refresh.term === term && refresh.key === refreshKey);
      const request = scope === "Users"
        ? searchPeople(term, 1, controller.signal).then((result) => { if (active) setPeople(result.items); return result.hasMore; })
        : searchStudios(term, 1, controller.signal, forceTitleSearch).then((result) => {
          if (active) setRemoteStudios(result.items);
          if (forceTitleSearch && requestedTitleRefresh.current === refresh) requestedTitleRefresh.current = null;
          return result.hasMore;
        });
      void request.then((hasMore) => {
        if (active) {
          lastFetchedSearch.current = searchCacheKey;
          setSocialHasMore(hasMore);
          setSocialError("");
        }
      })
        .catch(() => {
          if (active) {
            lastFetchedSearch.current = null;
            setSocialError("AniList search is unavailable right now.");
          }
        })
        .finally(() => { if (active) setSocialLoading(false); });
    }, 350);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [activeSocialKey, focused, scope, term, refreshKey]);

  useEffect(() => {
    if (scope !== "Manga" || browsing || popularManga) return;
    let active = true;
    void fetchChartAnime({ kind: "manga", sort: "Popular" }).then((items) => { if (active) setPopularManga(items); }, () => { if (active) setPopularManga([]); });
    return () => { active = false; };
  }, [scope, browsing, popularManga]);

  /** Pull to refresh: the catalog, the member's picks, and whatever this tab shows before or after a search. */
  async function refreshSearch() {
    if (refreshing) return;
    if (browsing) {
      browseForce.current = refreshKey + 1;
      setRefreshKey((value) => value + 1);
      return;
    }
    if (term && remoteTab(scope)) {
      if (scope === "Studios") requestedTitleRefresh.current = { scope, term, key: refreshKey + 1 };
      setRefreshKey((value) => value + 1);
      return;
    }
    setRefreshing(true);
    catalogRequest.current?.abort();
    const controller = new AbortController();
    catalogRequest.current = controller;
    setRefreshKey((value) => value + 1);
    setPopularSeed((value) => (value + 1) >>> 0);
    await Promise.allSettled([
      fetchPublicAnimeCatalog(true, controller.signal).then((items) => { setRefreshedCatalog(items.filter((anime) => !anime.unreleased && anime.cover)); setRefreshCatalogError(false); }).catch(() => { if (!controller.signal.aborted) setRefreshCatalogError(true); }),
      refreshRecommendations({ force: true, reconcile: true }),
      scope === "Manga" ? fetchChartAnime({ kind: "manga", sort: "Popular" }, true).then(setPopularManga) : undefined,
    ]);
    // A scan takes a minute or two, so it runs on after the pull indicator lets go, its rows arriving as they are found.
    if (scope === "Users" && !term) void similar.refresh();
    setRefreshing(false);
  }
  const recentSearches = !term && recent.length > 0 && <View style={{ gap: 8 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t("Recent")}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Clear recent searches" onPress={() => { void clearRecentSearches().then(setRecent); }} hitSlop={8} style={{ minHeight: 32, justifyContent: "center" }}><Text style={[s.small, { color: c.muted, fontWeight: "700" }]}>{t("Clear")}</Text></Pressable>
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {recent.map((item) => <View key={item} style={{ flexDirection: "row", alignItems: "center", borderRadius: 18, backgroundColor: c.surface, maxWidth: "100%" }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Search for ${item}`} onPress={() => { setQuery(item); setSelectedStudio(""); void rememberSearch(item).then(setRecent); }} style={({ pressed }) => ({ minHeight: 36, flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 12, paddingRight: 4, opacity: pressed ? 0.65 : 1 })}>
          <Icon name="time-outline" size={14} color={c.muted} /><Text numberOfLines={1} style={[s.small, { color: c.text, fontSize: 13, flexShrink: 1 }]}>{item}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${item} from recent searches`} onPress={() => { void forgetSearch(item).then(setRecent); }} hitSlop={6} style={{ width: 30, height: 36, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={13} color={c.muted} /></Pressable>
      </View>)}
    </View>
  </View>;

  async function loadMoreAtBottom(retry = false) {
    if (browsing) { await loadMoreBrowse(retry); return; }
    if (!remoteTab(scope) || !term) {
      const hasMore = scope === "Anime" ? popularTitles.length > visibleCount
        : scope === "Manga" ? false
          : selectedStudio ? studioTitles.length > visibleCount : studios.length > visibleCount;
      if (hasMore) setVisibleCount((current) => current + 48);
      return;
    }
    const generation = searchGeneration.current;
    if (!term || socialKey !== activeSocialKey || !socialHasMore || socialLoading || loadingPageFor.current === generation || (socialPageError && !retry)) return;
    loadingPageFor.current = generation;
    setSocialLoadingMore(true);
    setSocialPageError("");
    try {
      const next = socialPage.current + 1;
      let hasMore: boolean;
      if (scope === "Users") {
        const result = await searchPeople(term, next);
        if (generation !== searchGeneration.current) return;
        setPeople((current) => [...new Map([...current, ...result.items].map((person) => [person.userId, person])).values()]);
        hasMore = result.hasMore;
      } else {
        const result = await searchStudios(term, next);
        if (generation !== searchGeneration.current) return;
        setRemoteStudios((current) => [...new Map([...current, ...result.items].map((studio) => [studio.id, studio])).values()]);
        hasMore = result.hasMore;
      }
      socialPage.current = next;
      setSocialHasMore(hasMore);
    } catch {
      if (generation === searchGeneration.current) setSocialPageError("More results could not be loaded.");
    } finally {
      if (generation === searchGeneration.current) setSocialLoadingMore(false);
      if (loadingPageFor.current === generation) loadingPageFor.current = null;
    }
  }

  const years = useMemo(() => browseYears(), []);
  const filterControl = (currentScope: SearchTab) => {
    if (currentScope === "Anime" || currentScope === "Manga") {
      const kind: BrowseKind = currentScope === "Manga" ? "manga" : "anime";
      const filters = browse[kind];
      const manga = kind === "manga";
      const set = <K extends keyof BrowseFilters>(field: K, value: BrowseFilters[K]) => setBrowse((current) => ({ ...current, [kind]: { ...current[kind], [field]: value } }));
      const any = (values: string[]) => [ANY, ...values];
      const label = (name: string) => (value: string) => value === ANY ? t(name) : value;
      const count = activeFilterCount(filters);
      // The scroll view itself is the row (no wrapper): the swipe-tabs guard in renderSearchPage must sit directly on
      // it, or the tab pager takes sideways drags. It runs to the screen's edges so the last chips can scroll in.
      return <ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -20 }} contentContainerStyle={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20 }}>
          {count > 0 && <Pressable accessibilityRole="button" accessibilityLabel={`Reset ${count} ${count === 1 ? "filter" : "filters"}`} onPress={() => setBrowse((current) => ({ ...current, [kind]: defaultBrowseFilters(kind) }))}
            style={({ pressed }) => ({ minHeight: 36, borderRadius: 18, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.accentSoft, opacity: pressed ? 0.7 : 1 })}>
            <Icon name="close" size={14} color={c.accent} /><Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>{`${t("Reset")} (${count})`}</Text>
          </Pressable>}
          <FilterMenu label={t("Sort")} icon="swap-vertical-outline" values={[...BROWSE_SORTS]} value={filters.sort} onChange={(value) => set("sort", value as BrowseSort)} />
          {!!libraryUserId && <>
            <FilterMenu label={t("My list")} values={any(["Completed", "Not completed", "Not on my list"])} value={filters.list} display={label("My list")} onChange={value => set("list", value)} />
            <FilterMenu label={t("Sequels")} values={any(["Require completed prequel"])} value={filters.sequels} display={label("Sequels")} onChange={value => set("sequels", value)} />
          </>}
          <FilterMenu label={t("Format")} values={any(Object.keys(manga ? MANGA_FORMATS : ANIME_FORMATS))} value={filters.format} display={label("Format")} onChange={(value) => set("format", value)} />
          <FilterMenu label={t("Genre")} values={any(vocab?.genres ?? [])} value={filters.genre} display={label("Genre")} onChange={(value) => set("genre", value)} />
          <FilterMenu label={t("Tag")} values={any(vocab?.tags ?? [])} value={filters.tag} display={label("Tag")} onChange={(value) => set("tag", value)} />
          <FilterMenu label={t("Year")} values={any(years)} value={filters.year} display={label("Year")} onChange={(value) => set("year", value)} />
          {!manga && <FilterMenu label={t("Season")} values={any(Object.keys(SEASONS))} value={filters.season} display={label("Season")} onChange={(value) => set("season", value)} />}
          <FilterMenu label={t("Status")} values={any(Object.keys(STATUSES[kind]))} value={filters.status} display={label("Status")} onChange={(value) => set("status", value)} />
          <FilterMenu label={t("Country")} values={any(Object.keys(COUNTRIES))} value={filters.country} display={label("Country")} onChange={(value) => set("country", value)} />
          <FilterMenu label={t("Source")} values={any(Object.keys(SOURCES))} value={filters.source} display={label("Source")} onChange={(value) => set("source", value)} />
      </ScrollView>;
    }
    return <ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <FilterMenu label={t("Format")} values={SEARCH_FORMATS} value={format} onChange={setFormat} />
      <FilterMenu label={t("Genre")} values={["All genres", ...genres]} value={genre || "All genres"} onChange={(value) => setGenre(value === "All genres" ? "" : value)} />
      <Text numberOfLines={1} style={[s.small, { marginLeft: 2 }]}>{selectedStudio ? `${studioTitles.length} titles` : `${studios.length} studios`}</Text>
    </ScrollView>;
  };

  const searchLabel = t(libraryMode ? "Search shows" : SEARCH_LABELS[scope]);
  const renderSearchPage = (page: SearchTab, swipe: GestureType | undefined, active: boolean) => {
    const rows: SearchRow[] = [];
    const add = (key: string, render: () => ReactNode, gap = 18) => rows.push({ key, render, gap });
    const message = (key: string, text: string) => add(key, () => <Text style={s.body}>{text}</Text>);
    const loadingPosters = (key: string, label: string) => add(key, () => <PosterGridSkeleton columns={columns} label={label} posterWidth={posterWidth} showTitles={showTitles} />);
    const posters = (prefix: string, items: Anime[], emptyMessage: string, onOpen?: () => void, onSelect?: (anime: Anime) => void) => {
      if (!items.length) { message(`${prefix}:empty`, emptyMessage); return; }
      for (let offset = 0; offset < items.length; offset += columns) {
        const group = items.slice(offset, offset + columns);
        add(`${prefix}:${group[0].id}`, () => <AnimePosterGrid anime={group} width={posterWidth} showTitles={showTitles} onOpen={onOpen} onSelect={onSelect} libraryMode={libraryMode} />, 10);
      }
    };
    const forYou = (loadingLabel: string) => {
      add("recommendations:title", () => <Text style={s.sectionTitle}>{t("For You")}</Text>);
      if (recommendationsForView.length) posters("recommendations", recommendationsForView, "", undefined, openRecommendation);
      else if (recommendationsLoading) loadingPosters("recommendations:loading", loadingLabel);
      else message("recommendations:empty", "Your recommendations will appear here.");
      if (recommendationsError) add("recommendations:retry", () => <Pressable accessibilityRole="button" accessibilityLabel="Retry loading recommendations" disabled={recommendationsLoading} onPress={() => void refreshRecommendations({ force: true, reconcile: true })} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>{recommendationsError}</Text></Pressable>);
    };
    if (!active) return <RetainedSearchPage active={false} />;
    if (recentSearches) add("recent", () => recentSearches);
    if (page === "Anime" || page === "Manga" || (page === "Studios" && !term)) add("filters", () => swipe ? <GestureDetector gesture={Gesture.Native().blocksExternalGesture(swipe)}>{filterControl(page)}</GestureDetector> : filterControl(page));
    if (page === "Anime" && browseFilters.season !== ANY && browseFilters.year === ANY) add("filters:season-hint", () => <Text style={s.small}>{t("Pick a year too: AniList filters seasons within a year.")}</Text>, 12);
    if (((page === "Anime" && !browsing) || (page === "Studios" && !term)) && catalogFailure) add("catalog:error", () => <SearchRetry message={catalogFailure} label="Retry loading the full catalog" retrying={refreshing} onPress={() => void refreshSearch()} />);
    if ((page === "Anime" || page === "Manga") && browsing) {
      const noun = page === "Manga" ? "manga" : "titles";
      if (browseCurrent) posters(`browse:${page}`, visibleResults, browseCurrent.hasMore && filtersSet ? "No matches on these pages yet." : term ? `No ${noun} match your search${filtersSet ? " and filters" : ""}.` : `No ${noun} match these filters.`, remember);
      else if (browseFailure) add("browse:error", () => <SearchRetry message={browseFailure} label="Retry search" onPress={() => { browseFetched.current = null; setRefreshKey((value) => value + 1); }} />);
      else if (page === "Anime" && !filtersSet && localTitleResults.length) posters("titles:local", localTitleResults, "", remember);
      else loadingPosters("browse:loading", "Searching AniList");
      if (browseCurrent?.hasMore && filtersSet && !browseLoadingMore && !browseMoreFailure) add("browse:more", () => <Pressable accessibilityRole="button" onPress={() => void loadMoreBrowse(false)} style={{ padding: 16 }}><Text style={s.link}>{t("Load more")}</Text></Pressable>);
      if (browseMoreFailure) add("browse:page-error", () => <SearchRetry message={browseMoreFailure} label="Retry loading more results" onPress={() => void loadMoreBrowse(true)} />);
    }
    if (page === "Manga" && !browsing) {
      forYou("Finding manga you may like");
      add("manga:popular:title", () => <Text accessibilityRole="header" style={s.sectionTitle}>{t("Popular Manga")}</Text>);
      if (!popularManga) loadingPosters("manga:popular:loading", "Loading popular manga");
      else posters("manga:popular", popularManga.filter((manga) => !recommendationsForView.some((pick) => pick.id === manga.id)), "Popular manga could not be loaded. Pull to refresh.");
    }
    if (page === "Anime" && !browsing) {
      forYou("Finding anime you may like");
      add("popular:title", () => <Text style={s.sectionTitle}>{t("Popular Anime")}</Text>);
      if (searchCatalogLoading && !visiblePopularTitles.length) loadingPosters("popular:loading", "Loading popular anime");
      else posters("popular", visiblePopularTitles, catalogFailure ? "" : "Popular anime could not be loaded. Pull to refresh.");
    }
    if (remoteTab(page) && visibleSocialError) add("social:error", () => <SearchRetry message={visibleSocialError} label="Retry search" onPress={() => setRefreshKey((value) => value + 1)} />);
    if (page === "Users") {
      if (visibleSocialLoading) add("social:loading", () => <PeopleSkeleton label="Searching users" />);
      for (const person of visiblePeople) add(`person:${person.userId}`, () => <MemberRow person={person} />);
      if (term && !visibleSocialLoading && !visibleSocialError && !visiblePeople.length) message("people:empty", "No AniList users found.");
      if (!term) {
        message("people:prompt", "Search AniList members by username.");
        add("similar:title", () => <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={s.sectionTitle}>{t("People Like You")}</Text>
          <Text style={[s.small, { fontSize: 12 }]}>Fans of titles you rated highly, and people your follows follow, matched with your taste on this phone.</Text>
        </View>, 10);
        if (similar.signedIn === false) message("similar:signed-out", "Sign in with AniList to find people like you.");
        else if (similar.needsRatings) message("similar:ratings", "Rate at least 10 titles to find people like you.");
        else {
          for (const person of similar.people) add(`similar:${person.userId}`, () => <MemberRow person={{ userId: person.userId, username: person.username, avatarUrl: person.avatarUrl,
            reason: [`${person.percent}% match`, `${person.shared} rated in common`, person.typeName].filter(Boolean).join(" · ") }} />, 0);
          if (similar.scanning) {
            if (!similar.people.length) add("similar:loading", () => <PeopleSkeleton label="Looking for people like you" rows={3} />);
            add("similar:progress", () => <Text style={[s.small, { fontSize: 12 }]}>{similar.total ? `Checking people… ${similar.checked} of ${similar.total}` : "Finding people to check…"}</Text>);
          } else if (!similar.known || similar.signedIn == null) add("similar:loading", () => <PeopleSkeleton label="Looking for people like you" rows={3} />);
          else {
            if (!similar.people.length && (similar.failed || !similar.needsScan)) {
              message("similar:empty", similar.failed ? "Could not check anyone just now. Pull to refresh to try again." : "No close matches yet. Pull to refresh to check more people.");
            }
            if (similar.needsScan) {
              add("similar:scan", () => <View style={{ alignItems: "flex-start", marginTop: similar.people.length ? 8 : 0 }}>
                <Button
                  title={similar.people.length ? "Refresh matches" : "Find people like you"}
                  secondary={similar.people.length > 0}
                  compact={similar.people.length > 0}
                  icon={similar.people.length ? "refresh" : "people-outline"}
                  onPress={() => void similar.refresh()}
                />
              </View>);
            }
          }
        }
      }
    }
    if (page === "Studios") {
      if (term) {
        if (visibleSocialLoading && !visibleRemoteStudios.length) add("studios:loading", () => <DirectoryRowsSkeleton label="Searching studios" kind="studio" />);
        for (const studio of visibleRemoteStudios) {
          add(`studio-remote:${studio.id}`, () => <StudioSearchRow studio={studio} onOpen={() => {
            remember();
            router.push({ pathname: "/studio/[id]" as never, params: { id: String(studio.id) } } as never);
          }} />, 10);
        }
        if (!visibleSocialLoading && !visibleSocialError && !visibleRemoteStudios.length) message("studios:empty", "No studios match your search.");
      } else if (selectedStudio) {
        add("studio:title", () => <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to studios" onPress={() => setSelectedStudio("")} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: c.surface }}><Icon name="arrow-back" size={17} /></Pressable>
          <Text style={[s.sectionTitle, { flex: 1 }]} numberOfLines={1}>{selectedStudio}</Text><Text style={s.small}>{studioTitles.length} titles</Text>
        </View>);
        if (searchCatalogLoading && !visibleStudioTitles.length) loadingPosters("studio:posters:loading", "Loading studio titles");
        else posters("studio:posters", visibleStudioTitles, "No titles found for this studio and genre.");
      } else {
        if (searchCatalogLoading && !visibleStudios.length) add("studios:loading", () => <DirectoryRowsSkeleton label="Loading studios" kind="studio" />);
        for (const studio of visibleStudios) add(`studio:${studio.name}`, () => <Pressable accessibilityRole="button" onPress={() => { setSelectedStudio(studio.name); setVisibleCount(48); }} style={({ pressed }) => ({ minHeight: 58, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: c.border, opacity: pressed ? 0.65 : 1 })}><View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}><Icon name="business-outline" size={20} color={c.accent} /><Text style={s.cardTitle}>{studio.name}</Text></View><Text style={s.small}>{studio.count} {studio.count === 1 ? "title" : "titles"}</Text></Pressable>);
        if (!searchCatalogLoading && !studios.length) message("studios:empty", "No studios found.");
      }
    }
    if (remoteTab(page) && visibleSocialPageError) {
      add("social:page-error", () => <SearchRetry message={visibleSocialPageError} label="Retry loading more results" onPress={() => void loadMoreAtBottom(true)} />);
    }
    return <RetainedSearchPage active={active}><PullToRefresh refreshing={active && refreshing} onRefresh={() => void refreshSearch()} scrollOffset={pullOffset} indicatorTop={headerHeight + behindStatusBar} enabled={active}><Reanimated.FlatList<SearchRow>
      data={rows} keyExtractor={(row) => row.key} renderItem={({ item }) => <View style={{ marginBottom: item.gap }}>{item.render()}</View>}
      ref={searchScrollRefs[page]}
      style={{ flex: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      initialNumToRender={8} maxToRenderPerBatch={6} windowSize={5} removeClippedSubviews={false}
      onScroll={active ? onScroll : undefined} scrollEventThrottle={16}
      onEndReached={active ? () => void loadMoreAtBottom() : undefined} onEndReachedThreshold={0.8}
      overScrollMode="never"
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: headerHeight + behindStatusBar + 10, paddingBottom: 124 + insets.bottom, maxWidth: page === "Users" || (page === "Studios" && !selectedStudio) ? 620 : undefined, width: "100%", alignSelf: "center" }}
      ListFooterComponent={active && ((browsing && browseLoadingMore) || (!browsing && socialKey === activeSocialKey && socialLoadingMore)) ? (page === "Users" ? <PeopleSkeleton label="Loading more users" rows={1} /> : page === "Studios" ? <DirectoryRowsSkeleton label="Loading more studios" kind="studio" rows={2} /> : <PosterGridSkeleton columns={columns} label="Loading more titles" posterWidth={posterWidth} showTitles={showTitles} />) : null}
    /></PullToRefresh></RetainedSearchPage>;
  };

  return <View style={{ flex: 1, backgroundColor: c.background }}>
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1, overflow: "hidden" }}>
      <SearchHeader withTabs={!libraryMode} topInset={insets.top}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 2 }}>
          {/* Opened from Library's add button, this is a page of its own rather than the Search tab: it needs a way back. */}
          {libraryMode && <Pressable accessibilityRole="button" accessibilityLabel="Back to Library" hitSlop={4} onPress={() => (router.canGoBack() ? router.back() : router.replace("/library"))}
            style={({ pressed }) => ({ width: 44, height: 46, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}><Icon name="arrow-back" /></Pressable>}
          <View style={[s.row, { flex: 1, minHeight: 46, backgroundColor: c.surface, borderRadius: 24, paddingLeft: 14, paddingRight: 2 }]}>
            <Icon name="search-outline" color={c.muted} size={20} />
            <TextInput ref={input} accessibilityLabel={searchLabel} placeholder={`${searchLabel}…`} autoCapitalize={scope === "Users" ? "none" : undefined} autoCorrect={scope === "Users" ? false : undefined} placeholderTextColor={c.muted} value={query} onChangeText={(value) => { setQuery(value); setSelectedStudio(""); }} onSubmitEditing={remember} returnKeyType="search" hitSlop={{ top: 1, bottom: 1 }} style={{ flex: 1, minHeight: 44, color: c.text, fontSize: 16 }} />
            {!!query && <IconButton name="close-outline" label={t("Clear search")} onPress={() => { setQuery(""); setSelectedStudio(""); }} />}
          </View>
        </View>
      </SearchHeader>
      <ChromeFrame topInset={insets.top}>
        {libraryMode ? <ChromePageViewport height={headerHeight} overlap={0}>{renderSearchPage("Anime", undefined, true)}</ChromePageViewport> : <SwipeTabs fullHideNavigation tabs={SEARCH_TABS} value={scope} onChange={(value) => { setScope(value); setSelectedStudio(""); }} renderPage={renderSearchPage} />}
      </ChromeFrame>
    </KeyboardAvoidingView>
    <RecommendationPopup item={openPick} onClose={() => setOpenPick(null)} onResolved={resolveRecommendation} onCommitted={() => commitRecommendation(recommendationPool.length - 1)} onRestored={restoreRecommendation} />
  </View>;
}

function StudioSearchRow({ studio, onOpen }: { studio: StudioSearchItem; onOpen: () => void }) {
  const { c, s } = useUI();
  return <Pressable
    accessibilityRole="link"
    accessibilityLabel={`${studio.name}, ${studio.animation ? "Animation studio" : "Producer"}, ${studio.favourites.toLocaleString()} favourites`}
    onPress={onOpen}
    style={({ pressed }) => ({ padding: 12, borderRadius: 14, backgroundColor: c.surface, gap: 10, opacity: pressed ? 0.72 : 1 })}
  >
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
        <Icon name="business-outline" size={18} color={c.accent} />
        <Text numberOfLines={1} style={[s.cardTitle, { flex: 1 }]}>{studio.name}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name="heart" size={12} color="#E85D75" />
        <Text style={[s.small, { fontWeight: "700" }]}>{studio.favourites.toLocaleString()}</Text>
        <Icon name="chevron-forward" size={15} color={c.muted} />
      </View>
    </View>
    {studio.shows.length > 0 && (
      <View style={{ flexDirection: "row", gap: 6 }}>
        {studio.shows.slice(0, 6).map((show) => (
          <View key={show.id} style={{ flex: 1, maxWidth: 56, aspectRatio: 0.7, borderRadius: 6, overflow: "hidden", backgroundColor: c.background, alignItems: "center", justifyContent: "center" }}>
            {show.cover ? <CoverImage uri={show.cover} width={64} transition={120} style={{ width: "100%", height: "100%" }} /> : <Text style={{ color: c.text, fontSize: 16, fontWeight: "800" }}>{show.motif}</Text>}
          </View>
        ))}
      </View>
    )}
  </Pressable>;
}

function SearchRetry({ message, label, onPress, retrying = false }: { message: string; label: string; onPress: () => void; retrying?: boolean }) {
  const { s } = useUI();
  return <View style={{ alignItems: "flex-start", gap: 2 }}>
    <Text accessibilityRole="alert" style={s.small}>{message}</Text>
    <InlineButton title={retrying ? "Retrying…" : "Retry"} accessibilityLabel={retrying ? undefined : label} disabled={retrying} onPress={onPress} />
  </View>;
}

/** Hiding search controls must not rebuild the catalog, results and recommendation grids. */
function SearchHeader({ children, withTabs, topInset }: { children: ReactNode; withTabs: boolean; topInset: number }) {
  const chrome = useScrollChromeState();
  const travel = withTabs ? CHROME_STACK_HEIGHT : CHROME_HEADER_HEIGHT;
  const style = useAnimatedStyle(() => {
    const progress = chrome?.progress.value ?? 0;
    return { opacity: 1 - progress, transform: [{ translateY: -progress * travel }] };
  }, [chrome?.progress, travel]);
  return <Reanimated.View pointerEvents={chrome?.hidden ? "none" : "auto"} accessibilityElementsHidden={chrome?.hidden} importantForAccessibility={chrome?.hidden ? "no-hide-descendants" : "auto"} style={[{ position: "absolute", left: 0, top: topInset, right: 0, height: CHROME_HEADER_HEIGHT, justifyContent: "center", zIndex: 30, elevation: 30 }, style]}>{children}</Reanimated.View>;
}

/** Retain an inactive tab's last list and scroll position without rebuilding its rows while typing. */
function RetainedSearchPage({ active, children }: { active: boolean; children?: ReactNode }) {
  const [held, setHeld] = useState(children);
  if (active && held !== children) setHeld(children);
  return <>{active ? children : held}</>;
}

/**
 * Library's add page: a tap opens the log sheet for that show, since logging it is what you came to do (it used to
 * open the action menu, and Log was one more tap from there); a hold opens the action menu.
 */
function AnimePosterGrid({ anime, width, emptyMessage, showTitles = false, onOpen, onSelect, libraryMode = false }: { anime: Anime[]; width: number; emptyMessage?: string; showTitles?: boolean; onOpen?: () => void; onSelect?: (anime: Anime) => void; libraryMode?: boolean }) {
  const t = useStrings();
  const { c } = useUI();
  const openQuickAction = usePosterQuickAction();
  const longPressTriggered = useRef(false);
  const hold = (item: Anime) => {
    longPressTriggered.current = true;
    if (libraryMode) {
      onOpen?.();
      Keyboard.dismiss();
      if (openQuickAction) openQuickAction(item);
      else router.push({ pathname: "/quick-log", params: { id: String(item.id) } });
    } else openQuickAction?.(item);
  };
  const open = (item: Anime) => {
    if (longPressTriggered.current) { longPressTriggered.current = false; return; }
    if (libraryMode) {
      onOpen?.();
      Keyboard.dismiss();
      router.push({ pathname: "/quick-log", params: { id: String(item.id) } });
      return;
    }
    if (onSelect) { onSelect(item); return; }
    onOpen?.();
    router.push({ pathname: "/anime/[id]", params: { id: String(item.id) } });
  };
  if (!anime.length) return emptyMessage ? <Text style={{ color: c.muted, fontSize: 13 }}>{emptyMessage}</Text> : null;
  return <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 8, rowGap: 10 }}>
    {anime.map((item) => <Pressable key={item.id} accessibilityRole={libraryMode ? "button" : "link"} accessibilityLabel={item.title} accessibilityHint={libraryMode ? "Opens the log sheet for status, episodes and rating. Long press for more actions" : onSelect ? "Opens why it was picked for you. Long press for more actions" : "Long press for rating, watchlist, and other actions"} delayLongPress={350} onPressIn={() => { longPressTriggered.current = false; }} onLongPress={() => hold(item)} onPress={() => open(item)} style={({ pressed }) => ({ width, gap: 4, opacity: pressed ? 0.78 : 1 })}>
      <View style={{ width, aspectRatio: 0.70, borderRadius: 10, overflow: "hidden", backgroundColor: c.surface }}>
      {item.cover ? <CoverImage uri={item.cover} width={90} transition={120} style={{ width: "100%", height: "100%" }} /> : <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.surface }}><Text style={{ color: c.text, fontSize: 28, fontWeight: "800" }}>{item.motif}</Text></View>}
      <MyTitleOverlay animeId={item.id} />
      </View>
      {item.unreleased && <Text style={{ color: c.accent, fontSize: 11, fontWeight: "700" }}>{t("Upcoming")}</Text>}
      {showTitles && <Text numberOfLines={2} style={{ color: c.text, fontSize: 11, lineHeight: 14, fontWeight: "600", minHeight: 28 }}>{item.title}</Text>}
    </Pressable>)}
  </View>;
}
