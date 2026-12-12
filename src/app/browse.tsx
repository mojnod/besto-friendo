import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { Anime, MediaKind } from "../data/anime";
import {
  ANIME_FORMATS, ANY, BROWSE_SORTS, COUNTRIES, MANGA_FORMATS, SEASONS, SOURCES, STATUSES,
  activeFilterCount, browseTitles, browseYears, defaultBrowseFilters, loadBrowseVocabulary, type BrowseFilters, type BrowseSort,
} from "../data/browse";
import { messageOf } from "../data/error-message";
import { Icon, useUI } from "../design/ui";
import { FilterMenu, usePosterGrid } from "../components/app-ui";
import { CoverImage } from "../components/cover-image";
import { KindSwitch } from "../components/kind-switch";
import { LoadingGroup, SkeletonBlock } from "../components/home-skeletons";
import { InlineSpinner } from "../components/loading-spinner";
import { ScreenHeader } from "../components/screen-header";
import { FadeInOnce } from "../design/motion";

type Results = { key: string; items: Anime[]; hasMore: boolean; page: number };

/** Browse anime or manga by AniList's filters: sort, format, genre, tag, year, season, status, country and source. */
export default function BrowseScreen() {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ kind?: string; genre?: string; tag?: string }>();
  const [filters, setFilters] = useState<BrowseFilters>(() => ({ ...defaultBrowseFilters(params.kind === "manga" ? "manga" : "anime"), genre: params.genre || ANY, tag: params.tag || ANY }));
  const [typed, setTyped] = useState("");
  const [vocab, setVocab] = useState<{ genres: string[]; tags: string[] } | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<{ filters: BrowseFilters; message: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const { columns, width } = usePosterGrid(3);
  const key = JSON.stringify(filters);
  const request = useRef<AbortController | null>(null);

  useEffect(() => { void loadBrowseVocabulary().then(setVocab, () => undefined); }, []);
  // Typing settles for a moment before it searches, so each letter is not a request against AniList's rate limit.
  useEffect(() => {
    const timer = setTimeout(() => setFilters((current) => current.search === typed ? current : { ...current, search: typed }), 450);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    browseTitles(filters, 1, controller.signal).then((page) => { if (!controller.signal.aborted) setResults({ key, items: page.items, hasMore: page.hasMore, page: 1 }); },
      (cause) => { if (!controller.signal.aborted) setError({ filters, message: messageOf(cause, "Titles could not be loaded.") }); });
    return () => controller.abort();
  }, [filters, key]);

  const current = results?.key === key ? results : null;
  const failed = !current && error?.filters === filters;
  const more = useCallback(() => {
    if (!current?.hasMore || loadingMore) return;
    setLoadingMore(true);
    browseTitles(filters, current.page + 1).then((page) => {
      setResults((value) => value && value.key === key ? { key, items: [...value.items, ...page.items.filter((item) => !value.items.some((old) => old.id === item.id))], hasMore: page.hasMore, page: value.page + 1 } : value);
    }, () => undefined).finally(() => setLoadingMore(false));
  }, [current, filters, key, loadingMore]);

  const set = <K extends keyof BrowseFilters>(field: K, value: BrowseFilters[K]) => setFilters((value0) => ({ ...value0, [field]: value }));
  const manga = filters.kind === "manga";
  const formats = Object.keys(manga ? MANGA_FORMATS : ANIME_FORMATS);
  const years = useMemo(() => browseYears(), []);
  const count = activeFilterCount(filters);
  const any = (values: string[]) => [ANY, ...values];
  const label = (name: string) => (value: string) => value === ANY ? name : value;

  const header = <View style={{ gap: 12, paddingBottom: 14 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <KindSwitch value={filters.kind} onChange={(kind: MediaKind) => setFilters({ ...defaultBrowseFilters(kind), search: filters.search, genre: filters.genre, tag: filters.tag, sort: filters.sort })} />
      {count > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Reset filters" onPress={() => setFilters({ ...defaultBrowseFilters(filters.kind), search: filters.search })} style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 6 }}>
        <Text style={s.link}>Reset ({count})</Text>
      </Pressable>}
    </View>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, minHeight: 44, borderRadius: 22, backgroundColor: c.surface }}>
      <Icon name="search-outline" size={17} color={c.muted} />
      <TextInput value={typed} onChangeText={setTyped} placeholder={manga ? "Search manga" : "Search anime"} placeholderTextColor={c.muted} returnKeyType="search" onSubmitEditing={() => set("search", typed)}
        accessibilityLabel={manga ? "Search manga" : "Search anime"} style={[s.body, { flex: 1, color: c.text, paddingVertical: 8 }]} />
      {!!typed && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => { setTyped(""); set("search", ""); }} hitSlop={8}><Icon name="close" size={17} color={c.muted} /></Pressable>}
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, alignItems: "center" }} style={{ marginHorizontal: -18 }}>
      <View style={{ width: 10 }} />
      <FilterMenu label="Sort" icon="swap-vertical-outline" values={[...BROWSE_SORTS]} value={filters.sort} onChange={(value) => set("sort", value as BrowseSort)} />
      <FilterMenu label="Format" values={any(formats)} value={filters.format} display={label("Format")} onChange={(value) => set("format", value)} />
      <FilterMenu label="Genre" values={any(vocab?.genres ?? [])} value={filters.genre} display={label("Genre")} onChange={(value) => set("genre", value)} />
      <FilterMenu label="Tag" values={any(vocab?.tags ?? [])} value={filters.tag} display={label("Tag")} onChange={(value) => set("tag", value)} />
      <FilterMenu label="Year" values={any(years)} value={filters.year} display={label("Year")} onChange={(value) => set("year", value)} />
      {!manga && <FilterMenu label="Season" values={any(Object.keys(SEASONS))} value={filters.season} display={label("Season")} onChange={(value) => set("season", value)} />}
      <FilterMenu label="Status" values={any(Object.keys(STATUSES[filters.kind]))} value={filters.status} display={label("Status")} onChange={(value) => set("status", value)} />
      <FilterMenu label="Country" values={any(Object.keys(COUNTRIES))} value={filters.country} display={label("Country")} onChange={(value) => set("country", value)} />
      <FilterMenu label="Source" values={any(Object.keys(SOURCES))} value={filters.source} display={label("Source")} onChange={(value) => set("source", value)} />
      <View style={{ width: 10 }} />
    </ScrollView>
    {!manga && filters.season !== ANY && filters.year === ANY && <Text style={s.small}>Pick a year too: AniList filters seasons within a year.</Text>}
  </View>;

  return <>
    <Stack.Screen options={{ headerShown: false }} />
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenHeader title="Browse" />
      <FlatList<Anime> removeClippedSubviews={false} key={columns} data={current?.items ?? []} numColumns={columns} keyExtractor={(item) => String(item.id)}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        columnWrapperStyle={columns > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 28 + insets.bottom, gap: 14 }}
        ListHeaderComponent={header}
        renderItem={({ item }) => <FadeInOnce id={`browse:${item.id}`}><Pressable accessibilityRole="link" accessibilityLabel={`${item.title}${item.year ? `, ${item.year}` : ""}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(item.id) } })} style={({ pressed }) => ({ width, gap: 4, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ width, height: width * 1.45, borderRadius: 8, overflow: "hidden", backgroundColor: c.surface }}>
            {item.cover && <CoverImage uri={item.cover} width={width} style={{ width: "100%", height: "100%" }} />}
            {item.community > 0 && <View style={{ position: "absolute", left: 5, top: 5, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6, backgroundColor: "#000000B3" }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "800" }}>★ {item.community.toFixed(1)}</Text></View>}
          </View>
          <Text numberOfLines={2} style={[s.small, { color: c.text, fontWeight: "700", fontSize: 12, lineHeight: 15 }]}>{item.title}</Text>
          <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{[item.type, item.year].filter(Boolean).join(" · ")}</Text>
        </Pressable></FadeInOnce>}
        onEndReachedThreshold={0.6} onEndReached={more}
        ListEmptyComponent={failed ? <View style={{ gap: 8 }}>
          <Text accessibilityRole="alert" style={s.body}>{error?.message}</Text>
          <Pressable accessibilityRole="button" onPress={() => setFilters({ ...filters })} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>Try Again</Text></Pressable>
        </View> : current ? <Text style={s.body}>No titles match these filters.</Text> : <BrowseSkeleton columns={columns} width={width} />}
        ListFooterComponent={current?.hasMore && loadingMore ? <View style={{ paddingVertical: 16 }}><InlineSpinner /></View> : null} />
    </SafeAreaView>
  </>;
}

function BrowseSkeleton({ columns, width }: { columns: number; width: number }) {
  return <LoadingGroup label="Loading titles" style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
    {Array.from({ length: columns * 3 }, (_, index) => <View key={index} style={{ width, gap: 6 }}>
      <SkeletonBlock style={{ width, height: width * 1.45, borderRadius: 8 }} />
      <SkeletonBlock style={{ width: "85%", height: 11, borderRadius: 4 }} />
      <SkeletonBlock style={{ width: "50%", height: 9, borderRadius: 4 }} />
    </View>)}
  </LoadingGroup>;
}
