import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Keyboard, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import type { Anime, MediaKind } from "../data/anime";
import { kindOf, wordsFor } from "../data/media-words";
import { KindSwitch } from "./kind-switch";
import { filterProfileLibrary, groupProfileLibrarySections, profileFilterLabel, profileLibraryCounts, profileLibraryProgress, profileLibraryStatus, PROFILE_LIBRARY_FILTERS, PROFILE_LIBRARY_SORTS, type ProfileLibraryFilter, type ProfileLibrarySectionKey, type ProfileLibrarySort } from "../data/profile-library";
import { formatBucketScore } from "../data/rating-buckets";
import { loadRewatchingTitles } from "../data/library-rewatches";
import { ratingGridRange } from "../design/rating-grid-window";
import type { createOffsetStore } from "../design/scroll-window";
import { Icon, useUI } from "../design/ui";
import { SheetModal } from "./sheet-modal";
import { CoverImage } from "./cover-image";
import { WatchDiary } from "./watch-diary";
import { PosterGridSkeleton } from "./home-skeletons";

type GridProps = {
  offsets: ReturnType<typeof createOffsetStore>;
  scrollRef: RefObject<ScrollView | null>;
  viewportHeight: RefObject<number>;
  active: boolean;
};
const NO_REWATCHES: ReadonlySet<number> = new Set();

/** Browse the profile owner's visible library; changes to a visitor's own library stay on title pages. */
export function ProfileLibrary({ library: everything, loading = false, ownProfile, signedIn, error, userId, refreshKey, ...grid }: GridProps & {
  library: Anime[]; loading?: boolean; ownProfile: boolean; signedIn: boolean; error: string; userId?: string | null; refreshKey?: number;
}) {
  const { c, s } = useUI();
  const [kind, setKind] = useState<MediaKind>("anime");
  const words = wordsFor(kind);
  const library = useMemo(() => everything.filter((anime) => kindOf(anime) === kind), [everything, kind]);
  const kindCounts = useMemo(() => loading ? undefined : { anime: everything.filter((anime) => kindOf(anime) === "anime").length, manga: everything.filter((anime) => kindOf(anime) === "manga").length }, [loading, everything]);
  const [filter, setFilter] = useState<ProfileLibraryFilter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ProfileLibrarySort>("Recently updated");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<"Library" | "Diary">("Library");
  const watchingIds = useMemo(() => library.filter((anime) => anime.status === "watching").map((anime) => anime.id).sort((a, b) => a - b), [library]);
  const rewatchKey = `${userId}:${refreshKey ?? 0}:${watchingIds.join(",")}`;
  const [rewatches, setRewatches] = useState<{ key: string; ids: ReadonlySet<number> } | null>(null);
  useEffect(() => {
    if (!userId || !grid.active || view !== "Library" || (ownProfile && !signedIn)) return;
    let current = true;
    void loadRewatchingTitles(userId, watchingIds).then((ids) => { if (current) setRewatches({ key: rewatchKey, ids }); })
      .catch(() => { if (current) setRewatches({ key: rewatchKey, ids: NO_REWATCHES }); });
    return () => { current = false; };
  }, [userId, watchingIds, rewatchKey, grid.active, view, ownProfile, signedIn]);
  const rewatching = rewatches?.key === rewatchKey ? rewatches.ids : NO_REWATCHES;
  const [collapsed, setCollapsed] = useState<ReadonlySet<ProfileLibrarySectionKey>>(() => new Set());
  const toggleSection = useCallback((key: ProfileLibrarySectionKey) => setCollapsed((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  }), []);
  const { bottom } = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const activeFilters = Number(filter !== "all") + Number(sort !== "Recently updated");
  const filterLabel = profileFilterLabel(filter, kind);
  const term = useDeferredValue(query);
  const counts = useMemo(() => profileLibraryCounts(library), [library]);
  const items = useMemo(() => filterProfileLibrary(library, filter, term, sort), [library, filter, term, sort]);
  if (ownProfile && !signedIn) return <Text style={s.body}>Sign in to see your library.</Text>;
  return <View style={{ gap: 14 }}>
    {ownProfile && userId && <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 8 }}>
      {(["Library", "Diary"] as const).map((value) => <Pressable key={value} accessibilityRole="tab" accessibilityLabel={`${value} view`} accessibilityState={{ selected: view === value }} onPress={() => { Keyboard.dismiss(); setFiltersOpen(false); setView(value); }} style={({ pressed }) => ({ flex: 1, height: 34, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 17, backgroundColor: view === value ? c.accentSoft : c.surface, borderWidth: 1, borderColor: view === value ? c.accent : c.border, opacity: pressed ? 0.7 : 1 })}>
        <Icon name={value === "Diary" ? "calendar-outline" : "grid-outline"} size={14} color={view === value ? c.accent : c.text} /><Text numberOfLines={1} style={{ color: view === value ? c.accent : c.text, fontSize: 13, fontWeight: "800" }}>{value}</Text>
      </Pressable>)}
    </View>}
    {ownProfile && userId && view === "Diary" ? <WatchDiary key={userId} userId={userId} active={grid.active} refreshKey={refreshKey} /> : <View style={{ gap: 14 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      <KindSwitch value={kind} counts={kindCounts} onChange={(next) => { setKind(next); setFilter("all"); setCollapsed(new Set()); }} />
      <Pressable accessibilityRole="button" accessibilityLabel="Library Filters" accessibilityHint={`${filterLabel}, sorted by ${sort.toLowerCase()}`} accessibilityState={{ expanded: filtersOpen, selected: activeFilters > 0 }} onPress={() => { Keyboard.dismiss(); setFiltersOpen(true); }} style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 20, backgroundColor: activeFilters ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}>
        <Icon name="funnel-outline" size={16} color={activeFilters ? c.accent : c.muted} />
        <Text style={{ color: activeFilters ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>Filters{activeFilters ? ` · ${activeFilters}` : ""}</Text>
      </Pressable>
    </View>
    {!!error && <Text accessibilityRole="alert" style={s.body}>{error}</Text>}
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.surface }}>
      <Icon name="search-outline" size={17} color={c.muted} />
      <TextInput value={query} onChangeText={(value) => { setQuery(value); if (value.trim()) setCollapsed(new Set()); }} accessibilityLabel="Search this library" placeholder="Search this library" placeholderTextColor={c.muted} autoCorrect={false} autoCapitalize="none" returnKeyType="search" underlineColorAndroid="transparent" selectionColor={c.accent} style={{ flex: 1, minHeight: 44, color: c.text, fontSize: 14 }} />
      {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear library search" onPress={() => setQuery("")} hitSlop={8} style={{ minWidth: 32, minHeight: 44, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={18} color={c.muted} /></Pressable>}
    </View>
    {!loading && (!!query.trim() || filter !== "all") && <Text accessibilityLiveRegion="polite" style={s.small}>{items.length.toLocaleString()} {items.length === 1 ? "title" : "titles"}</Text>}
    {!loading && !items.length && !(error && !library.length) && <Text style={s.body}>{!library.length ? ownProfile ? "Your library is empty. Add a title to start tracking." : `No ${words.noun} in this library yet.` : query.trim() ? "No titles match this search and status." : `No titles with this ${kind === "manga" ? "reading" : "watch"} status yet.`}</Text>}
    {loading ? <PosterGridSkeleton label="Loading library" showTitles section columns={profileLibraryColumns(Math.min(width, 620) - 40)} active={grid.active} /> : <ProfileLibraryGrid kind={kind} items={items} collapsed={collapsed} onToggleSection={toggleSection} rewatching={rewatching} {...grid} />}
    <SheetModal visible={filtersOpen} onClose={() => setFiltersOpen(false)} closeLabel="Close library filters" grabber>
      <View style={{ maxHeight: height * 0.85, paddingTop: 24, paddingBottom: Math.max(bottom, 16), borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: c.background }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 12 }}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Library Filters</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Reset library filters" onPress={() => { setFilter("all"); setSort("Recently updated"); }} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}><Text style={{ color: c.accent, fontWeight: "700", fontSize: 14 }}>Reset</Text></Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 20 }}>
          <View style={{ gap: 10 }}>
            <Text accessibilityRole="header" style={s.cardTitle}>{kind === "manga" ? "Reading Status" : "Watch Status"}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {PROFILE_LIBRARY_FILTERS.filter((item) => (item.key !== "unassigned" && item.key !== "liked") || counts[item.key] > 0 || filter === item.key).map((item) => {
                const selected = filter === item.key;
                return <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={`${profileFilterLabel(item.key, kind)}: ${counts[item.key]} titles`} accessibilityState={{ selected }} onPress={() => { setFilter(item.key); if (item.key !== "all" && item.key !== "liked") setCollapsed((current) => { const next = new Set(current); next.delete(item.key as ProfileLibrarySectionKey); return next; }); }} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 12, borderRadius: 22, justifyContent: "center", borderWidth: 1, borderColor: selected ? c.accent : c.border, backgroundColor: selected ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}>
                  <Text style={{ color: selected ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>{profileFilterLabel(item.key, kind)} · {counts[item.key]}</Text>
                </Pressable>;
              })}
            </View>
          </View>
          <View style={{ gap: 10 }}>
            <Text accessibilityRole="header" style={s.cardTitle}>Sort by</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {PROFILE_LIBRARY_SORTS.map((value) => <Pressable key={value} accessibilityRole="button" accessibilityLabel={`Sort library by ${value.toLowerCase()}`} accessibilityState={{ selected: sort === value }} onPress={() => setSort(value)} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 12, borderRadius: 22, justifyContent: "center", borderWidth: 1, borderColor: sort === value ? c.accent : c.border, backgroundColor: sort === value ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}>
                <Text style={{ color: sort === value ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>{value}</Text>
              </Pressable>)}
            </View>
          </View>
        </ScrollView>
        <Pressable accessibilityRole="button" accessibilityLabel="Done filtering library" onPress={() => setFiltersOpen(false)} style={({ pressed }) => ({ minHeight: 46, marginHorizontal: 20, marginTop: 20, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), opacity: pressed ? 0.7 : 1 })}><Text style={{ color: c.accentText, fontSize: 14, fontWeight: "800" }}>Show {items.length.toLocaleString()} {items.length === 1 ? "title" : "titles"}</Text></Pressable>
      </View>
    </SheetModal>
    </View>}
  </View>;
}

const profileLibraryColumns = (contentWidth: number) => Math.max(4, Math.floor((contentWidth + 8) / 86));

const LibraryPoster = memo(function LibraryPoster({ anime, width, rewatching }: { anime: Anime; width: number; rewatching: boolean }) {
  const { c, s } = useUI();
  const status = profileLibraryStatus(anime.status, kindOf(anime));
  const progress = profileLibraryProgress(anime);
  return <Pressable accessibilityRole="link" accessibilityLabel={`${anime.title}, ${rewatching ? kindOf(anime) === "manga" ? "Rereading" : "Rewatching" : status}${progress ? `, ${progress}` : ""}${anime.score != null ? `, rated ${formatBucketScore(anime.score)}` : ""}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } })} style={({ pressed }) => ({ width, gap: 4, opacity: pressed ? 0.7 : 1 })}>
    <View style={{ width, height: width / 0.7, borderRadius: 8, overflow: "hidden", backgroundColor: c.surface }}>
      {anime.cover ? <CoverImage uri={anime.cover} width={width} style={{ width: "100%", height: "100%" }} /> : <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 5 }}><Text numberOfLines={4} style={[s.small, { textAlign: "center" }]}>{anime.title}</Text></View>}
      {rewatching && <View pointerEvents="none" style={{ position: "absolute", left: 4, top: 4, width: 22, height: 22, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: "#090A0DE8" }}><Icon name="refresh-outline" size={14} color={c.artworkAccent ?? c.accent} /></View>}
      {anime.score != null && <View style={{ position: "absolute", right: 4, top: 4, paddingHorizontal: 5, paddingVertical: 3, borderRadius: 6, backgroundColor: "#090A0DE8" }}><Text style={{ color: c.artworkAccent ?? c.accent, fontSize: 11, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{formatBucketScore(anime.score)}</Text></View>}
      {progress != null && <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingVertical: 4, backgroundColor: "#090A0DE8" }}><Text numberOfLines={1} style={{ textAlign: "center", color: "#FFFFFF", fontSize: 10, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{progress}</Text></View>}
    </View>
    <Text numberOfLines={2} style={{ height: 28, lineHeight: 14, fontSize: 11, fontWeight: "700", color: c.text }}>{anime.title}</Text>
  </Pressable>;
});

/** The profile owns scrolling, so mount only poster rows near its viewport without nesting a list. */
function ProfileLibraryGrid({ kind, items, collapsed, onToggleSection, rewatching, offsets, scrollRef, viewportHeight, active }: GridProps & { kind: MediaKind; items: Anime[]; collapsed: ReadonlySet<ProfileLibrarySectionKey>; onToggleSection: (key: ProfileLibrarySectionKey) => void; rewatching: ReadonlySet<number> }) {
  const { c, s } = useUI();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const box = useRef<View>(null);
  const [width, setWidth] = useState(0);
  const [top, setTop] = useState<number | null>(null);
  const contentWidth = width || Math.max(1, windowWidth - 40);
  const columns = profileLibraryColumns(contentWidth);
  const posterWidth = Math.max(1, (contentWidth - (columns - 1) * 8) / columns);
  const cardHeight = posterWidth / 0.7 + 32;
  const pitch = cardHeight + 12;
  const sections = useMemo(() => {
    const layouts = groupProfileLibrarySections(items, kind).map((section) => {
      const folded = collapsed.has(section.key);
      const rows = folded ? 0 : Math.ceil(section.items.length / columns);
      const height = rows ? 56 + rows * pitch : 50;
      return { ...section, folded, rows, height };
    });
    return layouts.map((section, index) => {
      const top = layouts.slice(0, index).reduce((sum, layout) => sum + layout.height, 0);
      return { ...section, top, gridTop: top + 56 };
    });
  }, [items, kind, collapsed, columns, pitch]);
  const contentHeight = sections.length ? sections[sections.length - 1].top + sections[sections.length - 1].height : 0;
  const offset = useSyncExternalStore(offsets.subscribe, () => active ? Math.floor(offsets.get() / 128) * 128 : 0, () => 0);
  const measure = useCallback(() => {
    const scroller = scrollRef.current as unknown as { getInnerViewRef?: () => unknown; getInnerViewNode?: () => unknown } | null;
    const inner = scroller?.getInnerViewRef?.() ?? scroller?.getInnerViewNode?.();
    if (inner) box.current?.measureLayout(inner as never, (_x, y) => setTop((current) => current != null && Math.abs(current - y) < 1 ? current : y), () => undefined);
  }, [scrollRef]);
  useEffect(() => { if (active) measure(); }, [measure, offset, items, active, contentWidth, windowHeight]);
  return <View ref={box} collapsable={false} onLayout={(event) => { setWidth(event.nativeEvent.layout.width); measure(); }} style={{ height: contentHeight }}>
    {sections.map((section) => {
      const range = active ? ratingGridRange(section.rows, pitch, (top ?? offset) + section.gridTop, offset, viewportHeight.current || windowHeight) : { start: 0, end: 0 };
      return <View key={section.key} style={{ position: "absolute", left: 0, right: 0, top: section.top, height: section.height }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${section.label}, ${section.items.length} titles`} accessibilityHint={section.folded ? "Shows this section" : "Hides this section"} accessibilityState={{ expanded: !section.folded }} onPress={() => onToggleSection(section.key)} style={({ pressed }) => ({ height: 48, flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.7 : 1 })}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.sectionTitle, { flexShrink: 1 }]}>{section.label} <Text style={s.small}>{section.items.length.toLocaleString()}</Text></Text>
          <Icon name={section.folded ? "chevron-forward" : "chevron-down"} size={16} color={c.muted} />
        </Pressable>
        {Array.from({ length: range.end - range.start }, (_, i) => range.start + i).map((row) => <View key={row} style={{ position: "absolute", left: 0, right: 0, top: 56 + row * pitch, height: cardHeight, flexDirection: "row", gap: 8 }}>
          {section.items.slice(row * columns, (row + 1) * columns).map((anime) => <LibraryPoster key={anime.id} anime={anime} width={posterWidth} rewatching={anime.status === "watching" && rewatching.has(anime.id)} />)}
        </View>)}
      </View>;
    })}
  </View>;
}
