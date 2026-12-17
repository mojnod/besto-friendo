import { useStrings } from "../data/languages";
import { chapterNotOut, useChapterNote } from "../data/reported-chapter";
import { discussionRoute } from "../data/discussion";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CoverImage } from "./cover-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect, useIsFocused } from "expo-router";
import { Animated, Platform, Pressable, SectionList, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Reanimated, { useAnimatedStyle } from "react-native-reanimated";
import { useLibraryData, useNoticeActions } from "../data/app-data";
import { usePagePreference } from "../data/use-page-preference";
import type { Anime } from "../data/anime";
import { kindOf, wordsFor } from "../data/media-words";
import { KindSwitch } from "./kind-switch";
import { getActiveQuickLogUserId, getCachedQuickLogLibrary, libraryIsFresh, loadQuickLogLibrary, quickLogSession, readCachedQuickLogLibrary, subscribeQuickLogChanges } from "../data/quick-log";
import { loadCollapsedSections, loadLibraryColumns, saveCollapsedSections } from "../data/library-preferences";
import { DEFAULT_LIBRARY_COLUMNS } from "../data/library-layout";
import { POSTER_GRID_GAP, usePosterGrid } from "./app-ui";
import { LibraryBulkBar } from "./library-bulk-bar";
import { loadAiredInfo, notYetAired, type AiredInfo } from "../data/aired-episodes";
import { airingCountdown } from "../data/home-feed";
import { showDialog } from "../design/dialog";
import { applyBulkChange, bulkLabel, type BulkChange } from "../data/bulk-library";
import { cacheAnimePreview } from "../data/anime-detail";
import { usePosterQuickAction } from "./poster-quick-actions";
import { Icon, useUI } from "../design/ui";
import { LoadingGroup, PosterGridSkeleton, SkeletonBlock } from "./home-skeletons";
import { BackToTop, ScrollFloating } from "./scroll-floating";
import { askChapterNotOut, progressNotice, useProgressTaps } from "./progress-taps";
import { useHoldRepeat } from "./hold-repeat";
import { LibraryFastScroll } from "./library-fast-scroll";
import { MAIN_TAB_BAR_HEIGHT } from "./main-tab-bar";
import { LibraryControls } from "./library-controls";
import { useChromeScroll, useRegisterScrollToTop, useScrollChromeActions } from "../design/scroll-chrome";
import { ChromeBackdrop, ChromeBlurTarget } from "../design/chrome-blur";

import { groupLibrarySections, type LibraryRow, type LibrarySection } from "../data/library-sections";
import { motion, useReducedMotion } from "../design/motion";
import { FadeImage } from "./fade-image";
import { displayScore } from "../data/score-format";
import { groupSeries, seriesKeys, useSeriesRelations, type SeriesGroup } from "../data/series";
import { SeriesSheet } from "./series-sheet";

// Liked is not a watch status: it shows the hearted titles, still grouped by status.
const filters = ["All", "Watching", "Plan to Watch", "Completed", "On hold", "Dropped", "Liked"] as const;
type Filter = typeof filters[number];
const statusKeys: Record<Filter, Anime["status"] | null> = { All: null, Watching: "watching", Completed: "completed", "Plan to Watch": "planned", "On hold": "on_hold", Dropped: "dropped", Liked: null };
/** The filter a link asks for: a watch status, or "liked". */
/** The filter's name for anime or manga: Reading and Plan to Read for manga. */
const filterLabel = (filter: Filter, kind: "anime" | "manga") => filter === "Watching" ? wordsFor(kind).watching : filter === "Plan to Watch" ? wordsFor(kind).planned : filter;
const filterFor = (status?: string): Filter => status === "liked" ? "Liked" : filters.find((value) => value !== "All" && value !== "Liked" && statusKeys[value] === status) ?? "All";
const AnimatedSectionList = Reanimated.createAnimatedComponent(SectionList<LibraryRow, LibrarySection>);

/**
 * The Library tab, shared by every entry point: tap a title for the rate/log
 * menu, long press for Quick Log, or Select to change many at once.
 */
export function LibraryGrid({ initialStatus }: { initialStatus?: string }) {
  const t = useStrings();
  const { c, s } = useUI();
  const focused = useIsFocused();
  const [phoneColumns, setColumns] = useState(DEFAULT_LIBRARY_COLUMNS);
  const { columns, width: posterWidth } = usePosterGrid(phoneColumns);
  const { library, updateQuickLog } = useLibraryData();
  const { showNotice } = useNoticeActions();
  const openPosterQuickAction = usePosterQuickAction();
  const insets = useSafeAreaInsets();
  const bottomInset = MAIN_TAB_BAR_HEIGHT + insets.bottom;
  const listRef = useRef<SectionList<LibraryRow, LibrarySection>>(null);
  useRegisterScrollToTop((animated) => listRef.current?.getScrollResponder()?.scrollTo({ y: 0, animated }));
  const [saved, setSaved] = useState<Anime[]>([]);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [listHeight, setListHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const seekLibrary = useCallback((y: number) => listRef.current?.getScrollResponder()?.scrollTo({ y, animated: false }), []);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const searchTerm = useDeferredValue(query.trim().toLowerCase());
  const [filter, setFilter] = useState<Filter>(() => filterFor(initialStatus));
  // The header floats over the list, frosted, and slides away as you scroll down; it comes back on the way up.
  const [headerHeight, setHeaderHeight] = useState(0);
  const onScroll = useChromeScroll(undefined, filter, true, undefined, headerHeight);
  const chromeProgress = useScrollChromeActions()?.progress;
  const headerSlide = useAnimatedStyle(() => ({ transform: [{ translateY: -headerHeight * (chromeProgress?.value ?? 0) }] }), [headerHeight, chromeProgress]);
  const appliedStatus = useRef(initialStatus);
  useFocusEffect(useCallback(() => {
    // A new status link updates the mounted tab; ordinary tab switches keep the chosen filter.
    if (appliedStatus.current === initialStatus) return;
    appliedStatus.current = initialStatus;
    if (initialStatus) setFilter(filterFor(initialStatus));
  }, [initialStatus]));
  const [showRatings] = usePagePreference("showPosterScores");
  const [showUnrated] = usePagePreference("showUnratedSection");
  const [hideUnreleased] = usePagePreference("hideUnreleasedPlanned");
  const [filterOpen, setFilterOpen] = useState(false);
  // Sections folded to just their header; tapping a header folds or unfolds it, remembered on the device.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { void loadCollapsedSections().then((titles) => setCollapsed(new Set(titles))); }, []);
  const toggleSection = useCallback((title: string) => setCollapsed((current) => {
    const next = new Set(current);
    if (next.has(title)) next.delete(title); else next.add(title);
    void saveCollapsedSections([...next]);
    return next;
  }), []);
  const [sort, setSort] = usePagePreference("librarySort");
  const [seriesView, setSeriesView] = usePagePreference("librarySeries");
  const [openSeries, setOpenSeries] = useState<SeriesGroup | null>(null);
  const [kind, setKind] = usePagePreference("libraryKind");
  const words = wordsFor(kind);
  const [confirmedIds, setConfirmedIds] = useState<Set<number>>(() => new Set());
  const confirmationTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => () => { confirmationTimers.current.forEach(clearTimeout); }, []);
  // The schedule behind the tracker's plus buttons: what has aired of each show being watched.
  const [airedInfo, setAiredInfo] = useState<ReadonlyMap<number, AiredInfo>>(() => new Map());
  // Only anime air on a schedule; manga chapters are logged without one.
  const trackedIds = useMemo(() => saved.filter((anime) => anime.status === "watching" && kindOf(anime) === "anime").map((anime) => anime.id).sort((a, b) => a - b).join(","), [saved]);
  useFocusEffect(useCallback(() => {
    if (!trackedIds) return;
    let active = true;
    void loadAiredInfo(trackedIds.split(",").map(Number)).then((info) => { if (active) setAiredInfo(info); }).catch(() => undefined);
    return () => { active = false; };
  }, [trackedIds]));
  // Select mode: tap titles to pick them, then change them all at once from the bar at the bottom.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    void loadLibraryColumns().then((density) => {
      if (active) setColumns(density);
    });
    void quickLogSession().then(async (id) => {
      // Paint the saved library first; the load below refreshes it.
      const cached = id ? await readCachedQuickLogLibrary(id) : null;
      if (active && cached) { setSignedIn(true); setSaved(cached); }
      // Downloaded a moment ago and nothing saved since that it lacks: keep it, rather than download it all again.
      if (id && cached && libraryIsFresh(id)) { if (active) setError(""); return; }
      const rows = id ? await loadQuickLogLibrary(id) : [];
      if (active) { setSignedIn(Boolean(id)); setSaved(rows); setError(""); }
    }).catch(() => { if (active) { setSignedIn(true); setError("Your library could not be loaded."); } });
    return () => { active = false; };
  }, []));
  // A rating or progress saved from a menu on this screen, or anywhere else, shows here at once.
  useEffect(() => subscribeQuickLogChanges((userId) => {
    if (userId !== getActiveQuickLogUserId()) return;
    const next = getCachedQuickLogLibrary(userId);
    if (next) setSaved(next);
    else void loadQuickLogLibrary(userId, { priority: "background" }).then(setSaved, () => undefined);
  }), []);
  const everything = useMemo(() => signedIn === null ? [] : signedIn ? saved : library, [signedIn, saved, library]);
  const kindCounts = useMemo(() => signedIn === null ? undefined : { anime: everything.filter((anime) => kindOf(anime) === "anime").length, manga: everything.filter((anime) => kindOf(anime) === "manga").length }, [signedIn, everything]);
  const source = useMemo(() => everything.filter((anime) => kindOf(anime) === kind), [everything, kind]);

  const items = useMemo(() => source.filter((anime) =>
    (filter === "All" || (filter === "Liked" ? Boolean(anime.favorite) : anime.status === statusKeys[filter] || (filter === "Watching" && confirmedIds.has(anime.id)))) && anime.title.toLowerCase().includes(searchTerm))
    .sort((a, b) => sort === "Rating" ? (b.score ?? -1) - (a.score ?? -1) : sort === "Title" ? a.title.localeCompare(b.title) : 0), [source, filter, searchTerm, sort, confirmedIds]);
  // Series view: a show's seasons become one poster with their overall rating; select mode keeps single titles.
  const grouping = seriesView && !selecting;
  const sourceIds = useMemo(() => grouping ? source.map((anime) => anime.id) : [], [grouping, source]);
  const relations = useSeriesRelations(sourceIds, grouping && Boolean(signedIn));
  const series = useMemo(() => {
    if (!grouping) return null;
    const groups = groupSeries(items, seriesKeys(source, relations));
    const byLead = new Map(groups.filter((group) => group.seasons.length > 1).map((group) => [group.lead.id, group]));
    const shown = groups.map((group) => group.lead);
    if (sort === "Rating") shown.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return { shown, byLead };
  }, [grouping, items, source, relations, sort]);
  const shownItems = series?.shown ?? items;
  const releaseInfo = sort === "Recent" ? airedInfo : null;
  const groupedSections = useMemo(() => groupLibrarySections(shownItems, confirmedIds, columns, releaseInfo ? (id) => releaseInfo.get(id)?.lastAt : undefined, kind, showUnrated, hideUnreleased), [shownItems, confirmedIds, columns, releaseInfo, kind, showUnrated, hideUnreleased]);
  const sections = useMemo(() => groupedSections.map((section) => collapsed.has(section.title) ? { ...section, data: [] } : section), [groupedSections, collapsed]);
  const openQuickLog = useCallback((anime: Anime) => { router.push({ pathname: "/quick-log", params: { id: String(anime.id) } }); }, []);
  const openMenu = useCallback((anime: Anime) => {
    if (openPosterQuickAction) openPosterQuickAction(anime);
    else { cacheAnimePreview(anime); router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } }); }
  }, [openPosterQuickAction]);
  const toggleSelected = useCallback((anime: Anime) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(anime.id)) next.delete(anime.id); else next.add(anime.id);
    return next;
  }), []);
  // Tap opens the rate/log menu and long press opens Quick Log, wherever the library was opened from. Select mode
  // makes both pick.
  const seriesByLead = series?.byLead;
  const openTitleOrSeries = useCallback((anime: Anime) => {
    const group = seriesByLead?.get(anime.id);
    if (group) setOpenSeries(group); else openMenu(anime);
  }, [seriesByLead, openMenu]);
  const tapAnime = selecting ? toggleSelected : openTitleOrSeries;
  const holdAnime = selecting ? toggleSelected : openQuickLog;
  const pressHint = selecting ? "Selects or deselects this title" : "Opens rating, watchlist, and other actions. Long press to quick log";
  const stopSelecting = useCallback(() => { setSelecting(false); setSelected(new Set()); }, []);
  const allShown = items.length > 0 && items.every((anime) => selected.has(anime.id));
  async function applyBulk(change: BulkChange) {
    const titles = source.filter((anime) => selected.has(anime.id));
    if (!titles.length || bulkProgress) return;
    setError("");
    const userId = await quickLogSession();
    if (!userId) { setError(t("Sign in to update your library.")); return; }
    setBulkProgress({ done: 0, total: titles.length });
    try {
      const result = await applyBulkChange(userId, titles, change, (done) => setBulkProgress({ done, total: titles.length }));
      const changed = result.saved + result.skipped;
      if (changed) showNotice(bulkLabel(change, changed));
      if (result.failed.length) {
        setError(`${result.failed.length} ${result.failed.length === 1 ? "title" : "titles"} could not be updated: ${result.failed[0].message}`);
        // Keep the ones that failed selected, so they can be tried again.
        setSelected(new Set(result.failed.map((item) => item.anime.id)));
      } else stopSelecting();
    } finally { setBulkProgress(null); }
  }
  // Taps add up on the poster at once and are saved together when they stop.
  const progressTaps = useProgressTaps({
    onSaved: ({ anime, from, entry }) => {
      const nextStatus = entry.status === "completed" ? "completed" : "watching";
      setSaved((current) => current.map((item) => item.id === anime.id ? { ...item, status: nextStatus, watched: entry.episodes } : item));
      updateQuickLog(anime.id, { status: nextStatus, watched: entry.episodes, favorite: entry.favorite, following: entry.following, score: entry.score });
      // A title finished by the tap stays in Watching a moment, with a check, instead of vanishing under the finger.
      setConfirmedIds((current) => new Set(current).add(anime.id));
      const oldTimer = confirmationTimers.current.get(anime.id);
      if (oldTimer) clearTimeout(oldTimer);
      confirmationTimers.current.set(anime.id, setTimeout(() => {
        setConfirmedIds((current) => { const next = new Set(current); next.delete(anime.id); return next; });
        confirmationTimers.current.delete(anime.id);
      }, 1400));
      showNotice(progressNotice(wordsFor(kindOf(anime)).unit, from, entry.episodes));
    },
    onError: setError,
  });
  const logTrackerEpisode = useCallback((anime: Anime) => {
    setError("");
    if (anime.unreleased) { setError("This title has not aired yet. You can add it to planned."); return; }
    if (!signedIn) { setError(`Sign in to update your ${wordsFor(kindOf(anime)).unit} progress.`); return; }
    progressTaps.tap(anime);
  }, [signedIn, progressTaps]);
  // Past the latest aired episode of a show still airing: asked first. "Log anyway" is for a schedule that is late.
  const { progressOf, saving: progressSaving, counted, tap } = progressTaps;
  // Holding + keeps logging, up to the latest episode that is out; one past that still asks first, by a tap.
  const holdTrackerEpisode = useCallback((anime: Anime) => {
    const watched = counted(anime);
    if (!signedIn || anime.unreleased || notYetAired(watched, airedInfo.get(anime.id)) || chapterNotOut(anime, watched)) return false;
    setError("");
    return tap(anime);
  }, [signedIn, counted, tap, airedInfo]);
  const addTrackerEpisode = useCallback((anime: Anime) => {
    const info = airedInfo.get(anime.id);
    const watched = counted(anime);
    if (chapterNotOut(anime, watched)) { askChapterNotOut(anime, watched, () => logTrackerEpisode(anime)); return; }
    if (!notYetAired(watched, info)) { logTrackerEpisode(anime); return; }
    showDialog(`Episode ${watched + 1} is not out yet`, `${anime.title} airs episode ${watched + 1} in ${airingCountdown(info!.nextAt, Date.now())}.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Log anyway", onPress: () => logTrackerEpisode(anime) },
    ]);
  }, [airedInfo, logTrackerEpisode, counted]);
  const renderLibraryRow = useCallback(({ item }: { item: LibraryRow }) => {
    if (!item.tracker) return <View style={{ flexDirection: "row", gap: POSTER_GRID_GAP, marginBottom: 10 }}>{item.anime.map((anime) => <PosterCell key={anime.id} anime={anime} width={posterWidth} showRatings={showRatings} hint={pressHint} onTap={tapAnime} onHold={holdAnime} selected={selecting ? selected.has(anime.id) : undefined} seasons={seriesByLead?.get(anime.id)?.seasons.length} />)}</View>;
    const anime = item.anime[0];
    const progress = progressOf(anime);
    return <TrackerCell kind={kind} anime={progress === anime.watched ? anime : { ...anime, watched: progress }} showRatings={showRatings} hint={pressHint} onTap={tapAnime} onHold={holdAnime} selected={selecting ? selected.has(anime.id) : undefined} onAdd={addTrackerEpisode} onAddHold={holdTrackerEpisode} pending={progressSaving(anime)} confirmed={confirmedIds.has(anime.id)} early={notYetAired(progress, airedInfo.get(anime.id))} />;
  }, [kind, showRatings, pressHint, tapAnime, holdAnime, selecting, selected, addTrackerEpisode, holdTrackerEpisode, progressOf, progressSaving, confirmedIds, posterWidth, airedInfo, seriesByLead]);
  return <View style={{ flex: 1, backgroundColor: c.background }}>
    <Reanimated.View onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)} style={[{ position: "absolute", top: insets.top, left: 0, right: 0, zIndex: 20, elevation: 20, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 }, headerSlide]}>
      <ChromeBackdrop style={{ top: -insets.top }} />
      {selecting ? <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Stop selecting" disabled={bulkProgress != null} onPress={stopSelecting} style={{ width: 48, height: 48, justifyContent: "center" }}><Icon name="close" /></Pressable>
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[s.sectionTitle, { flex: 1 }]}>{t("{n} selected").replace("{n}", String(selected.size))}</Text>
        <Pressable accessibilityRole="button" disabled={bulkProgress != null || !items.length} onPress={() => setSelected(allShown ? new Set() : new Set(items.map((anime) => anime.id)))} style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderRadius: 20, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ color: c.text, fontSize: 13, fontWeight: "800" }}>{allShown ? t("Clear") : t("Select All {n}").replace("{n}", String(items.length))}</Text>
        </Pressable>
      </View> : <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text accessibilityRole="header" style={[s.sectionTitle, { flex: 1 }]}>{t("Library")}</Text>
        {signedIn && source.some((anime) => anime.status === "planned") && <Pressable accessibilityRole="button" accessibilityLabel={kind === "manga" ? "What to read next" : "What to watch next"} accessibilityHint="Filter your list by genre, then Surprise Me or Smart Pick" onPress={() => router.push({ pathname: "/pick-next", params: { kind } } as never)} style={({ pressed }) => ({ width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 20, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
          <Icon name="gift-outline" size={18} />
        </Pressable>}
        {signedIn && source.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Rating Board" accessibilityHint="Shows your ratings in rows, to re-rate by dragging" onPress={() => router.push({ pathname: "/rating-board", params: { kind } } as never)} style={({ pressed }) => ({ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, borderRadius: 20, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
          <Icon name="tier-list" size={17} />
          <Text style={{ color: c.text, fontSize: 13, fontWeight: "800" }}>{t("Board")}</Text>
        </Pressable>}
        {signedIn && source.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Select titles to change them together" onPress={() => { setSelecting(true); setSelected(new Set()); }} style={({ pressed }) => ({ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, borderRadius: 20, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
          <Icon name="checkmark-circle-outline" size={17} />
          <Text style={{ color: c.text, fontSize: 13, fontWeight: "800" }}>{t("Select")}</Text>
        </Pressable>}
      </View>}
      {!selecting && <KindSwitch value={kind} counts={kindCounts} onChange={(next) => { setKind(next); setFilterOpen(false); }} />}
      <LibraryControls query={query} onQuery={setQuery} placeholder={"Search your " + words.noun}
        open={filterOpen} onToggle={() => setFilterOpen(!filterOpen)}
        statuses={filters.map((item) => filterLabel(item, kind))} status={filterLabel(filter, kind)}
        onStatus={(value) => setFilter(filters.find((item) => filterLabel(item, kind) === value) ?? "All")}
        sort={sort} onSort={setSort} series={seriesView} onSeries={signedIn ? setSeriesView : undefined} />
      {!!error && <Text accessibilityRole="alert" style={s.small}>{error}</Text>}
    </Reanimated.View>
    {/* The status bar keeps its glass while the header is away. */}
    <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: insets.top, zIndex: 21, elevation: 21 }}><ChromeBackdrop /></View>
    <ChromeBlurTarget>
    <AnimatedSectionList ref={listRef} sections={sections} keyExtractor={(row) => row.key} renderItem={renderLibraryRow} onScroll={onScroll} scrollEventThrottle={16}
      onLayout={event => setListHeight(event.nativeEvent.layout.height)} onContentSizeChange={(_, height) => setContentHeight(height)}
      stickySectionHeadersEnabled={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      initialNumToRender={8} maxToRenderPerBatch={6} windowSize={5} removeClippedSubviews={false}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: insets.top + headerHeight + 6, paddingBottom: (selecting ? 128 : 96) + bottomInset }}
      renderSectionHeader={({ section }) => <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingVertical: 4 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${t(section.title)}, ${section.count}`} accessibilityHint={collapsed.has(section.title) ? "Shows this section" : "Hides this section"} accessibilityState={{ expanded: !collapsed.has(section.title) }} onPress={() => toggleSection(section.title)} style={({ pressed }) => ({ flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.65 : 1 })}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.sectionTitle, { flexShrink: 1 }]}>{t(section.title)} <Text style={s.small}>{section.count}</Text></Text>
          <Icon name={collapsed.has(section.title) ? "chevron-forward" : "chevron-down"} size={16} color={c.muted} />
        </Pressable>
        {!selecting && signedIn && section.quickRateIds?.length && <Pressable accessibilityRole="button" accessibilityLabel="Quick Rate watched, unrated titles" onPress={() => router.push({ pathname: "/quick-rate", params: { source: "library" } })} style={({ pressed }) => ({ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, borderRadius: 20, backgroundColor: c.accentSoft, opacity: pressed ? 0.65 : 1 })}>
          <Icon name="star-outline" size={16} color={c.link ?? c.accent} /><Text style={[s.link, { fontSize: 13, fontWeight: "800" }]}>{t("Quick Rate")}</Text>
        </Pressable>}
      </View>}
      // Open sections get room below their posters; folded ones stack close.
      renderSectionFooter={({ section }) => <View style={{ height: section.data.length ? 12 : 2 }} />}
      ListEmptyComponent={signedIn === null ? (filter === "Watching" ? <LibraryTrackerSkeleton label={kind === "manga" ? "Loading manga you’re reading" : "Loading shows you’re watching"} active={focused} /> : <PosterGridSkeleton label={t("Loading your library")} columns={columns} posterWidth={posterWidth} aspectRatio={0.72} section active={focused} />) : !error ? <Text style={s.body}>{t(query ? `No matching ${words.noun}.` : `No ${words.noun} in this section yet.`)}</Text> : null}
    />
    <LibraryFastScroll key={JSON.stringify([kind, filter, sort, columns, [...collapsed]])} count={items.length} contentHeight={contentHeight} viewportHeight={listHeight} onSeek={seekLibrary} />
    </ChromeBlurTarget>
    {!selecting && <><ScrollFloating><Pressable accessibilityRole="button" accessibilityLabel={`Add ${words.noun} to your library`} accessibilityHint="Opens search" onPress={() => router.push({ pathname: "/search", params: { focus: "1", mode: "library" } })}
      style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), elevation: 6, shadowColor: "#000000", shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, opacity: pressed ? 0.8 : 1 })}>
      <Icon name="add" size={24} color={c.accentText} />
    </Pressable></ScrollFloating><BackToTop bottom={76} /></>}
    <SeriesSheet group={openSeries} onClose={() => setOpenSeries(null)} onOpen={(season) => { setOpenSeries(null); openMenu(season); }} />
    {selecting && <BulkDock><LibraryBulkBar kind={kind} count={selected.size} progress={bulkProgress} onApply={(change) => void applyBulk(change)} /></BulkDock>}
  </View>;
}

function LibraryTrackerSkeleton({ label, active }: { label: string; active: boolean }) {
  const { c } = useUI();
  return <LoadingGroup label={label} active={active} style={{ gap: 10 }}>
    <View style={{ height: 46, justifyContent: "center" }}><SkeletonBlock style={{ width: "33%", height: 17, borderRadius: 6 }} /></View>
    {[0, 1, 2].map((row) => <View key={row} style={{ minHeight: 98, flexDirection: "row", borderRadius: 14, overflow: "hidden", backgroundColor: c.surface }}>
      <SkeletonBlock style={{ width: 60, minHeight: 98, backgroundColor: c.background }} />
      <View style={{ flex: 1, justifyContent: "space-between", padding: 10 }}>
        <SkeletonBlock sweepOffset={70} style={{ width: "81%", height: 14, borderRadius: 5, backgroundColor: c.background }} />
        <SkeletonBlock sweepOffset={70} style={{ width: "48%", height: 10, borderRadius: 4, backgroundColor: c.background }} />
        <SkeletonBlock sweepOffset={70} style={{ width: "100%", height: 5, borderRadius: 3, backgroundColor: c.background }} />
      </View>
      <View style={{ width: 48, alignItems: "center", justifyContent: "center" }}><SkeletonBlock sweepOffset={280} style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: c.background }} /></View>
    </View>)}
  </LoadingGroup>;
}


/**
 * The select-mode actions above the tab bar, moving with it: when scrolling slides the tab bar away, the bar and
 * its fade drop into its place, like the add button (ScrollFloating). The strip under them stays solid, so posters
 * do not show beneath the bar once the tab bar has gone.
 */
function BulkDock({ children }: { children: ReactNode }) {
  const { c } = useUI();
  const insets = useSafeAreaInsets();
  const progress = useScrollChromeActions()?.navigationProgress;
  // Both sit at the navbar's full height and slide down with it by a transform; animating bottom and height re-ran
  // layout on every scroll frame.
  const drop = useAnimatedStyle(() => ({ transform: [{ translateY: MAIN_TAB_BAR_HEIGHT * (progress?.value ?? 0) }] }), [progress]);
  return <>
    <Reanimated.View pointerEvents="none" style={[{ position: "absolute", left: 0, right: 0, bottom: 0, height: insets.bottom + MAIN_TAB_BAR_HEIGHT, backgroundColor: c.background }, drop]} />
    <Reanimated.View pointerEvents="box-none" style={[{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + MAIN_TAB_BAR_HEIGHT }, drop]}>
      <LinearGradient pointerEvents="none" colors={[`${c.background}00`, `${c.background}D9`, c.background]} locations={[0, 0.66, 1]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 96 }} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>{children}</View>
    </Reanimated.View>
  </>;
}

/** `selected` is set only in select mode: whether this title is picked. */
type CellActions = { anime: Anime; hint: string; showRatings: boolean; onTap: (anime: Anime) => void; onHold: (anime: Anime) => void; selected?: boolean };

/**
 * The pick mark in select mode: a filled check when picked, an empty ring when not. Over a poster the ring is white on
 * a dark wash so it reads on any artwork; on a card (`onCard`) it is the muted border colour.
 */
function SelectMark({ selected, onCard = false }: { selected: boolean; onCard?: boolean }) {
  const { c } = useUI();
  return <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: selected ? (c.accentFill ?? c.accent) : onCard ? "transparent" : "#00000080", borderWidth: 2, borderColor: selected ? c.accent : onCard ? c.muted : "#FFFFFF" }}>
    {selected && <Icon name="checkmark" size={15} color={c.accentText} />}
  </View>;
}

const PosterCell = memo(function PosterCell({ anime, width, hint, showRatings, onTap, onHold, selected, seasons }: CellActions & { width: number; seasons?: number }) {
  const { c } = useUI();
  const held = useRef(false);
  return <View style={{ width, gap: 4 }}>
    <Pressable accessibilityRole={selected == null ? "button" : "checkbox"} accessibilityState={selected == null ? undefined : { checked: selected }} accessibilityLabel={`${anime.title}${seasons ? `, series of ${seasons}` : ""}${showRatings && anime.score != null ? `, ${seasons ? "overall" : "rated"} ${displayScore(anime.score)}` : ""}`} accessibilityHint={seasons && selected == null ? "Opens the series and its seasons ranked by your rating" : hint} delayLongPress={350} onPressIn={() => { held.current = false; }} onLongPress={() => { held.current = true; onHold(anime); }} onPress={() => { if (held.current) { held.current = false; return; } onTap(anime); }} style={({ pressed }) => ({ width, aspectRatio: 0.72, borderRadius: 8, overflow: "hidden", backgroundColor: c.surface, borderWidth: selected ? 3 : 0, borderColor: c.accent, opacity: pressed ? 0.65 : selected === false ? 0.7 : 1 })}>
      <CoverImage uri={anime.cover} width={width} style={{ width: "100%", height: "100%" }} />
      {selected != null && <View style={{ position: "absolute", top: 6, left: 6 }}><SelectMark selected={selected} /></View>}
      {!!seasons && <View pointerEvents="none" style={{ position: "absolute", top: 4, right: 4, flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 7, backgroundColor: "#0B0B0DE8" }}><Icon name="albums" size={11} color="#FFFFFF" /><Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "800" }}>{seasons}</Text></View>}
      {showRatings && anime.score != null && <View style={{ position: "absolute", right: 4, bottom: 4, paddingHorizontal: width < 80 ? 4 : 7, paddingVertical: 4, borderRadius: 8, backgroundColor: "#0B0B0DE8" }}><Text style={{ color: c.artworkAccent ?? c.accent, fontWeight: "800", fontSize: width < 80 ? 12 : 14 }}>{displayScore(anime.score)}</Text></View>}
    </Pressable>
  </View>;
});
const TrackerCell = memo(function TrackerCell({ kind, anime, hint, showRatings, onTap, onHold, selected, onAdd, onAddHold, pending, confirmed, early }: CellActions & { kind: "anime" | "manga"; onAdd: (anime: Anime) => void; onAddHold: (anime: Anime) => boolean; pending: boolean; confirmed: boolean; early: boolean }) {
  const { c, s } = useUI();
  const words = wordsFor(kind);
  const t = useStrings();
  const addHold = useHoldRepeat(() => onAddHold(anime));
  const chapter = useChapterNote(anime)?.replace(/^Ch /, t("Ch") + " ");
  const reduced = useReducedMotion();
  const held = useRef(false);
  const [countMotion] = useState(() => new Animated.Value(1));
  const [progress] = useState(() => new Animated.Value(anime.episodes ? anime.watched / anime.episodes : 0));
  const previousCount = useRef(anime.watched);
  useEffect(() => {
    const value = anime.episodes ? Math.min(1, anime.watched / anime.episodes) : 0;
    if (reduced) { countMotion.setValue(1); progress.setValue(value); previousCount.current = anime.watched; return; }
    if (previousCount.current !== anime.watched && confirmed) countMotion.setValue(0);
    previousCount.current = anime.watched;
    const animation = Animated.parallel([
      Animated.timing(countMotion, { toValue: 1, duration: motion.enter, useNativeDriver: Platform.OS !== "web", isInteraction: false }),
      Animated.timing(progress, { toValue: value, duration: motion.enter, useNativeDriver: Platform.OS !== "web", isInteraction: false }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [anime.watched, anime.episodes, confirmed, reduced, countMotion, progress]);
  return <View style={{ minHeight: 98, marginBottom: 10, borderRadius: 14, overflow: "hidden", backgroundColor: c.surface, flexDirection: "row", borderWidth: selected ? 2 : 0, borderColor: c.accent, opacity: selected === false ? 0.7 : 1 }}>
    {/* Tap and long press split the rate/log menu and Quick Log, so the row has no separate edit icon; screen readers
        reach the long-press one through this action. */}
    <Pressable accessibilityRole={selected == null ? "button" : "checkbox"} accessibilityState={selected == null ? undefined : { checked: selected }} accessibilityLabel={`${anime.title}, ${words.unit} ${anime.watched}${chapter ? ", " + chapter : ""}`} accessibilityHint={hint} accessibilityActions={selected == null ? [{ name: "hold", label: "Long press action" }] : undefined} onAccessibilityAction={(event) => { if (event.nativeEvent.actionName === "hold") onHold(anime); }} delayLongPress={350} onPressIn={() => { held.current = false; }} onLongPress={() => { held.current = true; onHold(anime); }} onPress={() => { if (held.current) { held.current = false; return; } onTap(anime); }} style={({ pressed }) => ({ flex: 1, flexDirection: "row", opacity: pressed ? 0.75 : 1 })}>
      {selected != null && <View style={{ justifyContent: "center", paddingHorizontal: 12 }}><SelectMark selected={selected} onCard /></View>}
      <FadeImage source={anime.cover ? { uri: anime.cover } : undefined} contentFit="cover" accessibilityLabel={`${anime.title} poster`} style={{ width: 60, height: "100%", minHeight: 98, backgroundColor: c.surface }} />
      <View style={{ flex: 1, paddingHorizontal: 10, paddingVertical: 10, justifyContent: "space-between", gap: 5 }}>
        <Text style={[s.cardTitle, { fontSize: 14, lineHeight: 18 }]} numberOfLines={2}>{anime.title}</Text>
        <Animated.Text accessibilityLiveRegion="polite" style={[s.small, { fontSize: 12, opacity: countMotion, transform: [{ translateY: countMotion.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) }] }]}>{confirmed ? t("Logged") + " · " : ""}<Text style={{ color: c.accent, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{t(words.Unit + " {n}").replace("{n}", String(anime.watched))}</Text>{anime.episodes ? ` / ${anime.episodes}` : ""}{chapter && ` · ${chapter}`}{showRatings && anime.score != null ? ` · ${anime.score.toFixed(1)}` : ""}</Animated.Text>
        {anime.episodes > 0 && <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: anime.episodes, now: anime.watched }} style={{ height: 5, borderRadius: 3, overflow: "hidden", backgroundColor: c.border }}><Animated.View style={{ height: 5, backgroundColor: (c.accentFill ?? c.accent), transformOrigin: "left", transform: [{ scaleX: progress }] }} /></View>}
      </View>
    </Pressable>
    <View style={{ justifyContent: "center" }}>
      {selected == null && anime.watched > 0 && <Pressable accessibilityRole="button" accessibilityLabel={`${words.Unit} ${anime.watched} discussion for ${anime.title}`} onPress={() => router.push(discussionRoute(anime.id, anime.watched, kind))}
        style={({ pressed }) => ({ width: 48, minHeight: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.65 : 1 })}><Icon name="chatbubble-outline" size={19} color={c.muted} /></Pressable>}
      {selected == null && <Pressable accessibilityRole="button" accessibilityLabel={early ? `Episode ${anime.watched + 1} of ${anime.title} is not out yet` : `Log ${words.unit} ${anime.watched + 1} of ${anime.title}`} accessibilityHint={pending ? `${words.Unit} ${anime.watched} is being saved. Tap again to log more` : "Tap again quickly, or hold, to log several"} accessibilityState={{ busy: pending }} onPress={() => onAdd(anime)} {...addHold} style={({ pressed }) => ({ width: 48, minHeight: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.65 : early ? 0.4 : 1 })}><Icon name={confirmed && !pending ? "checkmark-circle" : early ? "add-circle-outline" : "add-circle"} size={20} color={c.accent} /></Pressable>}
    </View>
  </View>;
});
