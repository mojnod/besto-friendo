import { useStrings } from "../../data/languages";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { BackHandler, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Reanimated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CHROME_STACK_HEIGHT, ChromeFrame, ChromePageViewport, ChromeTabBar, useChromeScroll, useChromeTopInset, useRegisterScrollToTop } from "../../design/scroll-chrome";
import { ScrollFloating } from "../../components/scroll-floating";
import { TodayFeed } from "../../components/today-feed";
import { PullToRefresh } from "../../components/pull-to-refresh";
import { RankedList, exploreListLayout } from "../../components/explore-lists";
import { CharacterChart } from "../../components/character-chart";
import { CharacterRowsSkeleton } from "../../components/home-skeletons";
import { AiringSchedule } from "../../components/airing-schedule";
import { ProfileReviewCard, ReviewCardsSkeleton } from "../../components/profile-review-card";
import { isBlocked, useBlockedUsers } from "../../data/blocks";
import { fetchReviewsPage, type ProfileReview } from "../../data/profile-reviews";
import { matchesAnimeFormat, type Anime, type MediaKind } from "../../data/anime";
import { fetchSeasonalAnimeFor } from "../../data/home-feed";
import { FilterButton, FilterMenu, PosterRailSkeleton } from "../../components/app-ui";
import { Icon, useUI } from "../../design/ui";
import { currentUpcomingSeasons, fetchChartAnime, previousSeason, sortSeasonsNewestFirst, toChartAnime, type ChartAnime, type ChartSort } from "../../data/explore-boards";
import { useSwipeTabMotion } from "../../design/swipe-tab-motion";
import { useMountedPages } from "../../design/lazy-pages";
import { dragLockHandlers } from "../../design/drag-lock";
import { messageOf } from "../../data/error-message";
import { fetchTopCharacters, type ChartCharacter } from "../../data/anilist/characters";
import { toggleCharacterFavourite } from "../../data/anilist/library";
import { currentUserId } from "../../data/session";
import { useNoticeActions } from "../../data/app-data";
import { LoadMoreFooter } from "../../components/loading-spinner";
import { ViewModeToggle } from "../../components/explore-controls";
import { EXPLORE_TABS, ExploreTabBar, type ExploreTab } from "../../components/explore-tab-bar";

const tabs = EXPLORE_TABS;
const GENRES = ["All genres", "Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Horror", "Mahou Shoujo", "Mecha", "Music", "Mystery", "Psychological", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller"];
const ANIME_FORMATS: Record<string, string[] | null> = { All: null, Shows: ["TV", "TV_SHORT", "ONA"], Movies: ["MOVIE"], Specials: ["SPECIAL", "OVA"] };
const MANGA_FORMATS: Record<string, string[] | null> = { All: null, Manga: ["MANGA"], "Light Novels": ["NOVEL"], "One Shots": ["ONE_SHOT"] };
const thisYear = new Date().getFullYear();
const YEARS = ["All years", ...Array.from({ length: 8 }, (_, index) => String(thisYear - index))];

type Loadable<T> = { items: T; loading: boolean; error: string };

/** Home: Today (your feed), the season's anime and this week's schedule, AniList's charts, and new reviews. */
export default function Explore() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const top = CHROME_STACK_HEIGHT + useChromeTopInset(); // the chrome, plus the status bar the page runs behind
  const { width } = useWindowDimensions();
  const { section, view } = useLocalSearchParams<{ section?: string; view?: string }>();
  const [tab, setTab] = useState<ExploreTab>(() => tabs.includes(section as ExploreTab) ? section as ExploreTab : "Today");
  const tabIndex = tabs.indexOf(tab);
  const mounted = useMountedPages(tabIndex, tabs.length);
  const [seasonalMounted, chartsMounted, reviewsMounted] = [mounted[1], mounted[2], mounted[3]];
  const [filterOpen, setFilterOpen] = useState(false);
  useBlockedUsers();

  // Scroll position per pane, for the chrome and for Back.
  const paneOffsets = useRef(new Map<ExploreTab, number>());
  const tabNow = useRef(tab);
  useEffect(() => { tabNow.current = tab; }, [tab]);
  const onScroll = useChromeScroll((offset) => { paneOffsets.current.set(tabNow.current, offset); }, tab, true, undefined, CHROME_STACK_HEIGHT);
  type PaneScroller = { scrollTo?: (options: { y: number; animated: boolean }) => void; scrollToOffset?: (options: { offset: number; animated: boolean }) => void };
  const paneScrollRefs = useRef(new Map<ExploreTab, PaneScroller>());
  const paneRefs = useMemo(() => Object.fromEntries(tabs.map((pane) => [pane, (node: unknown) => { if (node) paneScrollRefs.current.set(pane, node as PaneScroller); else paneScrollRefs.current.delete(pane); }])) as Record<ExploreTab, (node: unknown) => void>, []);
  useRegisterScrollToTop((animated) => {
    const pane = paneScrollRefs.current.get(tab);
    if (pane?.scrollToOffset) pane.scrollToOffset({ offset: 0, animated });
    else pane?.scrollTo?.({ y: 0, animated });
  });
  const { swipe, moveTo, tabWidth, pageStyle, indicatorStyle } = useSwipeTabMotion(tabIndex, tabs.length, width, (next) => { setTab(tabs[next]); setFilterOpen(false); });
  const changeTab = useCallback((next: ExploreTab) => { moveTo(tabs.indexOf(next), false); setTab(next); setFilterOpen(false); }, [moveTo]);

  useEffect(() => { if (tabs.includes(section as ExploreTab)) changeTab(section as ExploreTab); }, [section, changeTab]);

  // Android Back: the other panes go back to Today; Today scrolled down goes to the top; at the top it leaves.
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (tab !== "Today") { changeTab("Today"); return true; }
      if ((paneOffsets.current.get("Today") ?? 0) <= 24) return false;
      paneScrollRefs.current.get("Today")?.scrollTo?.({ y: 0, animated: true });
      paneOffsets.current.set("Today", 0);
      return true;
    });
    return () => subscription.remove();
  }, [tab, changeTab]));

  // --- Today ---
  const [homeRefreshing, setHomeRefreshing] = useState(false);
  const homeRefreshingRef = useRef(false);
  const [homeRefreshToken, setHomeRefreshToken] = useState(0);
  const finishHomeRefresh = useCallback(() => { homeRefreshingRef.current = false; setHomeRefreshing(false); }, []);
  const refreshHome = useCallback(() => {
    if (homeRefreshingRef.current) return;
    homeRefreshingRef.current = true;
    setHomeRefreshing(true);
    requestAnimationFrame(() => setHomeRefreshToken((token) => token + 1));
  }, []);

  // --- Seasonal ---
  const [seasonView, setSeasonView] = useState<"Season" | "Schedule">(view === "calendar" ? "Schedule" : "Season");
  const [calendarRequest, setCalendarRequest] = useState(0);
  const seasonOptions = useMemo(() => sortSeasonsNewestFirst([...currentUpcomingSeasons(), previousSeason(), ...Array.from({ length: 8 }, (_, back) => {
    const prev = previousSeason();
    const order = ["Winter", "Spring", "Summer", "Fall"] as const;
    const index = order.indexOf(prev.season) - (back + 1);
    return { season: order[((index % 4) + 4) % 4], year: prev.year + Math.floor(index / 4) };
  })]), []);
  const [seasonChoice, setSeasonChoice] = useState(() => { const current = currentUpcomingSeasons()[0]; return `${current.season} ${current.year}`; });
  const selectedSeason = seasonOptions.find((item) => `${item.season} ${item.year}` === seasonChoice) ?? seasonOptions[0];
  const [seasonFormat, setSeasonFormat] = useState("Shows");
  const [seasonGenre, setSeasonGenre] = useState("All genres");
  const [seasonSort, setSeasonSort] = useState<"Popular" | "Rating" | "New">("Popular");
  const [seasonal, setSeasonal] = useState<Loadable<ChartAnime[]> & { key: string }>({ key: "", items: [], loading: true, error: "" });
  const seasonKey = `${selectedSeason.season} ${selectedSeason.year}`;
  const loadSeason = useCallback(async (force = false) => {
    setSeasonal((current) => ({ ...current, loading: true, error: "" }));
    try {
      const items = await fetchSeasonalAnimeFor(selectedSeason.season, selectedSeason.year, force);
      setSeasonal({ key: seasonKey, items: items.map((anime) => toChartAnime(anime)), loading: false, error: "" });
    } catch (cause) { setSeasonal({ key: seasonKey, items: [], loading: false, error: messageOf(cause, "This season could not be loaded.") }); }
  }, [selectedSeason.season, selectedSeason.year, seasonKey]);
  useEffect(() => { if (seasonalMounted) void loadSeason(); }, [seasonalMounted, loadSeason]);
  const visibleSeason = useMemo(() => {
    const items = (seasonal.key === seasonKey ? seasonal.items : []).filter((anime) => matchesAnimeFormat(anime.type, seasonFormat) && (seasonGenre === "All genres" || anime.genres.includes(seasonGenre)));
    if (seasonSort === "Rating") return [...items].sort((a, b) => b.community - a.community);
    if (seasonSort === "New") return [...items].sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""));
    return items;
  }, [seasonal, seasonKey, seasonFormat, seasonGenre, seasonSort]);

  // --- Charts ---
  const [chartPick, setChartPick] = useState<"Anime" | "Manga" | "Characters">("Anime");
  const chartKind: MediaKind = chartPick === "Manga" ? "manga" : "anime";
  const showCharacters = chartPick === "Characters";
  const [chartSort, setChartSort] = useState<ChartSort>("Top rated");
  const [chartFormat, setChartFormat] = useState("All");
  const [chartGenre, setChartGenre] = useState("All genres");
  const [chartYear, setChartYear] = useState("All years");
  const [rankedView, setRankedView] = useState<"Cards" | "List">("Cards");
  const [chart, setChart] = useState<Loadable<ChartAnime[]>>({ items: [], loading: true, error: "" });
  const formats = chartKind === "manga" ? MANGA_FORMATS : ANIME_FORMATS;
  const loadChart = useCallback(async (force = false) => {
    setChart((current) => ({ ...current, loading: true, error: "" }));
    try {
      const items = await fetchChartAnime({ kind: chartKind, sort: chartSort, genre: chartGenre === "All genres" ? null : chartGenre, year: chartYear === "All years" ? null : Number(chartYear), formats: formats[chartFormat] ?? null }, force);
      setChart({ items, loading: false, error: "" });
    } catch (cause) { setChart({ items: [], loading: false, error: messageOf(cause, "Charts are unavailable right now.") }); }
  }, [chartKind, chartSort, chartGenre, chartYear, chartFormat, formats]);
  useEffect(() => { if (chartsMounted && !showCharacters) void loadChart(); }, [chartsMounted, loadChart, showCharacters]);

  // --- Charts: Characters ---
  const { showNotice } = useNoticeActions();
  const [characters, setCharacters] = useState<{ items: ChartCharacter[]; page: number; hasMore: boolean; loading: boolean; loaded: boolean; error: string }>({ items: [], page: 0, hasMore: true, loading: false, loaded: false, error: "" });
  const characterRequest = useRef(0);
  const loadCharacters = useCallback(async (page: number, force = false) => {
    const serial = ++characterRequest.current;
    setCharacters((current) => ({ ...current, loading: true, error: "" }));
    try {
      const result = await fetchTopCharacters(page, force);
      if (serial !== characterRequest.current) return;
      setCharacters((current) => {
        const items = page === 1 ? result.characters : [...current.items, ...result.characters.filter((row) => !current.items.some((held) => held.id === row.id))];
        return { items, page, hasMore: result.hasMore, loading: false, loaded: true, error: "" };
      });
    } catch (cause) {
      if (serial === characterRequest.current) setCharacters((current) => ({ ...current, loading: false, error: messageOf(cause, "Top characters could not be loaded.") }));
    }
  }, []);
  useEffect(() => { if (chartsMounted && showCharacters && !characters.loaded && !characters.loading && !characters.error) void loadCharacters(1); }, [chartsMounted, showCharacters, characters.loaded, characters.loading, characters.error, loadCharacters]);
  const favouriteCharacter = useCallback((item: ChartCharacter) => {
    if (!currentUserId()) { showNotice("Sign in with AniList to favourite characters."); return; }
    const patch = (isFavourite: boolean, favourites: number) => setCharacters((current) => ({ ...current, items: current.items.map((row) => row.id === item.id ? { ...row, isFavourite, favourites } : row) }));
    patch(!item.isFavourite, Math.max(0, item.favourites + (item.isFavourite ? -1 : 1)));
    void toggleCharacterFavourite(item.id).catch((cause: unknown) => {
      patch(item.isFavourite, item.favourites);
      showNotice(messageOf(cause, "Your favourite could not be saved."));
    });
  }, [showNotice]);

  // --- Reviews ---
  const [reviewSort, setReviewSort] = useState<"new" | "top">("new");
  const [reviews, setReviews] = useState<{ items: ProfileReview[]; page: number; hasMore: boolean; loading: boolean; error: string }>({ items: [], page: 0, hasMore: true, loading: true, error: "" });
  const reviewRequest = useRef(0);
  const loadReviews = useCallback(async (page: number) => {
    const serial = ++reviewRequest.current;
    setReviews((current) => ({ ...current, loading: true, error: "" }));
    try {
      const result = await fetchReviewsPage(reviewSort, page);
      if (serial !== reviewRequest.current) return;
      setReviews((current) => ({ items: page === 1 ? result.reviews : [...current.items, ...result.reviews], page, hasMore: result.hasMore, loading: false, error: "" }));
    } catch (cause) { if (serial === reviewRequest.current) setReviews((current) => ({ ...current, loading: false, error: messageOf(cause, "Reviews could not be loaded.") })); }
  }, [reviewSort]);
  useEffect(() => { if (reviewsMounted) void loadReviews(1); }, [reviewsMounted, loadReviews]);

  const [refreshingPane, setRefreshingPane] = useState<ExploreTab | null>(null);
  async function refreshPane(pane: ExploreTab) {
    setRefreshingPane(pane);
    try {
      if (pane === "Seasonal") await loadSeason(true);
      else if (pane === "Charts") await (showCharacters ? loadCharacters(1, true) : loadChart(true));
      else if (pane === "Reviews") await loadReviews(1);
    } finally { setRefreshingPane(null); }
  }

  useFocusEffect(useCallback(() => {
    if (view !== "calendar") return;
    setSeasonView("Schedule");
    setCalendarRequest((request) => request + 1);
    changeTab("Seasonal");
    router.setParams({ view: undefined });
  }, [view, changeTab]));

  const listLayout = (pane: ExploreTab) => exploreListLayout(top + 10, 124 + insets.bottom, tab === pane ? onScroll : undefined);
  const seasonViewFloat = <ScrollFloating center bottom={14}>
    <Pressable accessibilityRole="button" accessibilityLabel={seasonView === "Season" ? "Show this week's schedule" : "Show this season's titles"}
      onPress={() => { setCalendarRequest(0); setSeasonView(seasonView === "Season" ? "Schedule" : "Season"); }}
      hitSlop={4} style={({ pressed }) => ({ height: 36, paddingHorizontal: 12, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, elevation: 6, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, opacity: pressed ? 0.8 : 1 })}>
      <Icon name={seasonView === "Season" ? "calendar-outline" : "grid-outline"} size={16} />
      <Text style={{ color: c.text, fontSize: 13, fontWeight: "800", includeFontPadding: false }}>{t(seasonView === "Season" ? "Schedule" : "Season")}</Text>
    </Pressable>
  </ScrollFloating>;

  function renderPane(pane: ExploreTab) {
    if (pane === "Today") return <PullToRefresh refreshing={homeRefreshing} onRefresh={refreshHome} indicatorTop={top} enabled={tab === pane}>
      <Reanimated.ScrollView showsVerticalScrollIndicator={false} ref={paneRefs.Today} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: top + 10, paddingBottom: 124 + insets.bottom, gap: 20 }} onScroll={tab === pane ? onScroll : undefined} scrollEventThrottle={16} keyboardShouldPersistTaps="handled" overScrollMode="never">
        <TodayFeed activePane={tab === pane} pageSwipeGesture={swipe} refreshToken={homeRefreshToken} onRefreshComplete={finishHomeRefresh} />
      </Reanimated.ScrollView>
    </PullToRefresh>;
    if (pane === "Seasonal" && seasonView === "Schedule") return <AiringSchedule listRef={paneRefs.Seasonal} layout={listLayout(pane)} pageSwipeGesture={swipe} calendarRequest={calendarRequest} />;
    const wrap = (list: React.ReactNode) => <PullToRefresh refreshing={refreshingPane === pane} onRefresh={() => void refreshPane(pane)} indicatorTop={top} enabled={tab === pane}>{list}</PullToRefresh>;
    if (pane === "Seasonal") return wrap(<RankedList listRef={paneRefs.Seasonal} layout={listLayout(pane)} items={visibleSeason} view="Cards" showRank={false} showYear={false}
      header={<>
        <View style={{ gap: 2 }}>
          <View style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1, alignItems: "flex-start" }}><FilterMenu variant="header" label="Season" values={seasonOptions.map((option) => option.season + " " + option.year)} value={seasonKey} display={key => { const [season, year] = key.split(" "); return t("{season} {year}").replace("{season}", t(season)).replace("{year}", year); }} onChange={setSeasonChoice} /></View>
            <SeasonStep direction="previous" target={seasonOptions[seasonOptions.indexOf(selectedSeason) + 1]} onStep={setSeasonChoice} />
            <SeasonStep direction="next" target={seasonOptions[seasonOptions.indexOf(selectedSeason) - 1]} onStep={setSeasonChoice} />
          </View>
          <View style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <FilterButton iconOnly open={filterOpen} active={seasonFormat !== "Shows" || seasonGenre !== "All genres"} onPress={() => setFilterOpen(!filterOpen)} />
            <View style={{ flex: 1 }} />
            <FilterMenu label="Sort" icon="swap-vertical" values={["Popular", "Rating", "New"]} value={seasonSort} onChange={(value) => setSeasonSort(value as typeof seasonSort)} />
          </View>
        </View>
        {filterOpen && <ScrollView horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: "center", paddingRight: 20 }}>
          <FilterMenu label="Format" values={["Shows", "Movies", "Specials", "All"]} value={seasonFormat} onChange={setSeasonFormat} />
          <FilterMenu label="Genre" values={GENRES} value={seasonGenre} onChange={setSeasonGenre} />
        </ScrollView>}
      </>}
      empty={seasonal.loading ? <PosterRailSkeleton /> : seasonal.error ? <Text style={s.small}>{seasonal.error}</Text> : <Text style={s.small}>{t("No titles match this season and filter.")}</Text>} />);
    if (pane === "Charts") {
      const chartMenu = <FilterMenu label="Chart" values={["Anime", "Manga", "Characters"]} value={chartPick} onChange={(value) => { setChartPick(value as typeof chartPick); setChartFormat("All"); setFilterOpen(false); }} />;
      if (showCharacters) return wrap(<CharacterChart listRef={paneRefs.Charts} layout={listLayout(pane)} items={characters.items} loadingMore={characters.loading && characters.items.length > 0}
        onEndReached={() => { if (characters.hasMore && !characters.loading && !characters.error && characters.items.length) void loadCharacters(characters.page + 1); }}
        onFavourite={favouriteCharacter}
        header={<>
          <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>{chartMenu}</View>
          <Text style={s.small}>{t("The most favourited characters on AniList. Tap the heart to add one to your favourites.")}</Text>
          {!!characters.error && characters.items.length > 0 && <Pressable accessibilityRole="button" onPress={() => void loadCharacters(characters.page + 1)}><Text accessibilityRole="alert" style={s.small}>{characters.error}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>}
        </>}
        empty={characters.error ? <Pressable accessibilityRole="button" onPress={() => void loadCharacters(1)}><Text accessibilityRole="alert" style={s.small}>{characters.error}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>
          : !characters.loaded ? <CharacterRowsSkeleton /> : <Text style={s.small}>{t("No characters to show right now.")}</Text>} />);
      return wrap(<RankedList listRef={paneRefs.Charts} layout={listLayout(pane)} items={chart.items} view={rankedView}
      header={<>
        <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
          {chartMenu}
          <FilterButton iconOnly={width < 390} open={filterOpen} active={chartSort !== "Top rated" || chartFormat !== "All" || chartYear !== "All years" || chartGenre !== "All genres"} onPress={() => setFilterOpen(!filterOpen)} />
          <View style={{ flex: 1 }} />
          <ViewModeToggle view={rankedView} onChange={setRankedView} />
        </View>
        {filterOpen && <ScrollView horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: "center", paddingRight: 20 }}>
          <FilterMenu label="Sort" values={["Top rated", "Popular", "Trending"]} value={chartSort} onChange={(value) => setChartSort(value as ChartSort)} />
          <FilterMenu label="Format" values={Object.keys(formats)} value={chartFormat} onChange={setChartFormat} />
          <FilterMenu label="Year" values={YEARS} value={chartYear} onChange={setChartYear} />
          <FilterMenu label="Genre" values={GENRES} value={chartGenre} onChange={setChartGenre} />
        </ScrollView>}
      </>}
      empty={chart.loading ? <PosterRailSkeleton /> : chart.error ? <Text style={s.small}>{chart.error}</Text> : <Text style={s.small}>{t("No titles match these filters.")}</Text>} />);
    }
    return wrap(<Reanimated.FlatList<ProfileReview> showsVerticalScrollIndicator={false} key={`reviews:${reviewSort}`} ref={paneRefs.Reviews as never} {...listLayout(pane)}
      data={reviews.items.filter((review) => !isBlocked(review.userId))}
      keyExtractor={(review) => review.id}
      renderItem={({ item }) => <View style={{ paddingBottom: 12 }}><ProfileReviewCard review={item} lines={3} showAuthor /></View>}
      onEndReached={() => { if (reviews.hasMore && !reviews.loading && !reviews.error && reviews.items.length) void loadReviews(reviews.page + 1); }} onEndReachedThreshold={0.6}
      ListHeaderComponent={<View style={{ gap: 10, paddingBottom: 14 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>{t(reviewSort === "new" ? "New Reviews on AniList" : "Top Reviews on AniList")}</Text>
        <View style={{ alignItems: "flex-start" }}><FilterMenu label="Sort" values={["Newest", "Top rated"]} value={reviewSort === "new" ? "Newest" : "Top rated"} onChange={(value) => setReviewSort(value === "Newest" ? "new" : "top")} /></View>
        {!!reviews.error && <Pressable accessibilityRole="button" onPress={() => void loadReviews(reviews.items.length ? reviews.page + 1 : 1)}><Text accessibilityRole="alert" style={s.small}>{reviews.error}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>}
      </View>}
      ListEmptyComponent={reviews.loading ? <ReviewCardsSkeleton lines={3} active={tab === pane} /> : null}
      ListFooterComponent={<LoadMoreFooter loading={reviews.loading && reviews.items.length > 0} />} />);
  }

  return <View style={{ flex: 1, backgroundColor: c.background }}>
    <ChromeFrame topInset={insets.top}>
      <View pointerEvents="box-none" style={{ overflow: "visible", position: "relative", zIndex: 20, elevation: 20 }}>
        <ChromeTabBar fullHide><ExploreTabBar value={tab} onPress={changeTab} indicator={<Reanimated.View collapsable={false} pointerEvents="none" style={[{ position: "absolute", bottom: -1, left: 0, height: 3, backgroundColor: (c.accentFill ?? c.accent), borderRadius: 3, width: tabWidth, transform: [{ translateX: tabIndex * tabWidth }] }, indicatorStyle]} />} /></ChromeTabBar>
      </View>
      <ChromePageViewport><GestureDetector gesture={swipe}><View style={{ flex: 1, overflow: "hidden" }}>
        <Reanimated.View collapsable={false} style={[{ flex: 1, width: width * tabs.length, flexDirection: "row", transform: [{ translateX: -tabIndex * width }] }, pageStyle]}>
          {tabs.map((pane, paneIndex) => <View key={pane} accessibilityElementsHidden={pane !== tab} importantForAccessibility={pane === tab ? "auto" : "no-hide-descendants"} style={{ width, flexGrow: 0, overflow: "hidden" }}>{mounted[paneIndex] ? renderPane(pane) : null}</View>)}
        </Reanimated.View>
      </View></GestureDetector></ChromePageViewport>
    </ChromeFrame>
    {tab === "Seasonal" && seasonViewFloat}
  </View>;
}

/** One season back (older) or on (newer) from the Seasonal heading; dimmed and inert at the end of the list. */
function SeasonStep({ direction, target, onStep }: { direction: "previous" | "next"; target?: { season: Anime["season"]; year: number }; onStep: (key: string) => void }) {
  const { c } = useUI();
  const key = target ? `${target.season} ${target.year}` : null;
  return <Pressable accessibilityRole="button" accessibilityLabel={key ? `${direction === "previous" ? "Previous" : "Next"} season, ${key}` : `No ${direction} season`} accessibilityState={{ disabled: !key }} disabled={!key} onPress={() => { if (key) onStep(key); }} hitSlop={4}
    style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: !key ? 0.35 : pressed ? 0.65 : 1 })}>
    <Icon name={direction === "previous" ? "chevron-back" : "chevron-forward"} size={18} color={c.text} />
  </Pressable>;
}
