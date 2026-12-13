import { useStrings } from "../data/languages";
/* eslint-disable react-hooks/immutability -- Reanimated shared values are intentionally mutated by press handlers. */
import { memo, useCallback, useRef, type ReactElement, type ReactNode, type Ref } from "react";
import { Pressable, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type RefreshControlProps, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { CoverImage } from "./cover-image";
import { usePosterQuickAction } from "./poster-quick-actions";
import { POSTER_GRID_GAP, usePosterGrid } from "./app-ui";
import { Icon, useUI } from "../design/ui";
import { cardMetaLine, genreLine, metaLine } from "../data/chart-meta";
import { MyTitleColumn, MyTitleLine, useMyTitle } from "./my-title-tag";
import type { ChartAnime } from "../data/explore-boards";

/**
 * The long lists on Explore. Each is a virtualized list, so only the rows on (and just off)
 * the screen are built; items are memoised so scrolling and filter changes redraw only what changed.
 */

function HoldPressable({ children, style, accessibilityLabel, accessibilityHint, onPress, onLongPress, pressedOpacity = 0.7 }: {
  children: ReactNode;
  style: ViewStyle;
  accessibilityLabel: string;
  accessibilityHint: string;
  onPress: () => void;
  onLongPress: () => void;
  pressedOpacity?: number;
}) {
  const { c } = useUI();
  const progress = useSharedValue(0);
  const longPressTriggered = useRef(false);
  const cue = useAnimatedStyle(() => ({ width: `${progress.value * 100}%`, opacity: progress.value }));
  return <Pressable
    accessibilityRole="link"
    accessibilityLabel={accessibilityLabel}
    accessibilityHint={accessibilityHint}
    delayLongPress={350}
    onPressIn={() => { longPressTriggered.current = false; cancelAnimation(progress); progress.value = withTiming(1, { duration: 350, easing: Easing.linear }); }}
    onLongPress={() => { longPressTriggered.current = true; progress.value = 1; onLongPress(); }}
    onPressOut={() => { cancelAnimation(progress); progress.value = withTiming(0, { duration: 120, easing: Easing.out(Easing.quad) }); }}
    onPress={() => { if (!longPressTriggered.current) onPress(); }}
    style={({ pressed }) => [style, { position: "relative", opacity: pressed ? pressedOpacity : 1 }]}
  >
    {children}
    <Reanimated.View pointerEvents="none" style={[{ position: "absolute", top: 0, left: 0, height: 2, borderRadius: 1, backgroundColor: (c.accentFill ?? c.accent), zIndex: 5 }, cue]} />
  </Pressable>;
}

export const RankedRow = memo(function RankedRow({ item, index, score, showRank, showYear, onHold, onOpen }: { item: ChartAnime; index: number; score: number | undefined; showRank: boolean; showYear: boolean; onHold: (item: ChartAnime) => void; onOpen?: () => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  const startLabel = item.canStartHere === "no, sequel" ? "Sequel" : item.canStartHere === "no, prequel" ? "Prequel" : null;
  const mine = useMyTitle(item.id);
  return <HoldPressable accessibilityLabel={`${showRank ? `Rank ${index + 1}, ` : ""}${item.title}`} accessibilityHint="Long press for Quick Log, rating, and watchlist actions" onLongPress={() => onHold(item)} onPress={onOpen ?? (() => router.push(("/anime/" + item.id) as never))} pressedOpacity={0.65} style={{ flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
    {showRank && <Text style={[s.small, { width: 23, textAlign: "center", color: index < 3 ? c.accent : c.muted, fontWeight: "800" }]}>{index + 1}</Text>}
    <View style={{ width: 52, height: 73, borderRadius: 6, overflow: "hidden", backgroundColor: c.surface }}><CoverImage uri={item.cover} width={52} style={{ width: "100%", height: "100%" }} />{startLabel && <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, paddingHorizontal: 6, paddingVertical: 2, borderBottomLeftRadius: 3, backgroundColor: "rgba(0,0,0,0.8)" }}><Text style={{ color: c.artworkAccent ?? c.accent, fontSize: 9, lineHeight: 13 }}>{t(startLabel)}</Text></View>}</View>
    <View style={{ flex: 1, gap: 3 }}><Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14, lineHeight: 18 }]}>{item.title}</Text>{!!(metaLine(item, showYear, t) || item.franchiseSeasonCount) && <Text style={s.small}>{[metaLine(item, showYear, t), item.franchiseSeasonCount && item.franchiseSeasonCount > 1 ? t("{n} seasons").replace("{n}", String(item.franchiseSeasonCount)) : ""].filter(Boolean).join(" · ")}</Text>}{!!genreLine(item.genres, 3, t) && <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{genreLine(item.genres, 3, t)}</Text>}<View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Icon name="person-outline" size={12} color={c.muted} /><Text style={[s.small, { fontSize: 11 }]}>{item.ratingCount ? item.ratingCount.toLocaleString() : "—"}</Text></View><MyTitleLine mine={mine} /></View>
    {score !== undefined && <Text style={[s.cardTitle, { color: c.accent, fontSize: 15 }]}>{score.toFixed(2)}</Text>}
  </HoldPressable>;
});

export const RankedCard = memo(function RankedCard({ item, index, score, showRank, showYear, showWatchers, posterWidth, onHold, onOpen }: { item: ChartAnime; index: number; score: number | undefined; showRank: boolean; showYear: boolean; showWatchers: boolean; posterWidth: number; onHold: (item: ChartAnime) => void; onOpen?: () => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  const startLabel = item.canStartHere === "no, sequel" ? "Sequel" : item.canStartHere === "no, prequel" ? "Prequel" : null;
  const mine = useMyTitle(item.id);
  return <HoldPressable accessibilityLabel={`${showRank ? `Rank ${index + 1}, ` : ""}${item.title}`} accessibilityHint="Long press for Quick Log, rating, and watchlist actions" onLongPress={() => onHold(item)} onPress={onOpen ?? (() => router.push(("/anime/" + item.id) as never))} style={{ width: posterWidth, borderRadius: 12, overflow: "hidden" }}>
      <View><CoverImage uri={item.cover} width={posterWidth} style={{ width: "100%", aspectRatio: 0.72, backgroundColor: c.surface }} />{showRank && <View style={{ position: "absolute", top: 8, left: 8, backgroundColor: "#090A0DE8", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 }}><Text style={{ color: c.artworkAccent ?? c.accent, fontSize: 13, fontWeight: "900" }}>#{index + 1}</Text></View>}{startLabel && <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, paddingHorizontal: 8, paddingVertical: 2, borderBottomLeftRadius: 3, backgroundColor: "rgba(0,0,0,0.8)" }}><Text style={{ color: c.artworkAccent ?? c.accent, fontSize: 10, lineHeight: 15 }}>{t(startLabel)}</Text></View>}{item.franchiseSeasonCount && item.franchiseSeasonCount > 1 && <View style={{ position: "absolute", top: startLabel ? 20 : 8, right: 8, backgroundColor: "#090A0DE8", borderRadius: 8, borderLeftWidth: 2, borderLeftColor: c.artworkAccent ?? c.accent, paddingHorizontal: 7, paddingVertical: 4 }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "700" }}>{t("{n} seasons").replace("{n}", String(item.franchiseSeasonCount))}</Text></View>}<LinearGradient pointerEvents="none" colors={["#07090B00", "#07090BA6", "#07090BF5"]} locations={[0, 0.45, 1]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 92, paddingHorizontal: 9, paddingBottom: 8, justifyContent: "flex-end" }}>
        {/* The community's score and count on the left; yours and your watch status opposite, on the right. */}
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 6 }}><View style={{ flexShrink: 1 }}>
        {/* Dark enough behind the score that it reads on bright poster art. */}
        <Text style={{ color: c.artworkAccent ?? c.accent, fontSize: 19, lineHeight: 22, fontWeight: "900", fontVariant: ["tabular-nums"], textShadowColor: "#000000", textShadowRadius: 4 }}>{score !== undefined ? score.toFixed(2) : "—"}</Text>
        {/* Seasonal counts members who watched it; the charts count raters, since they rank by ratings. */}
        {showWatchers
          ? item.watchers !== undefined && <View accessibilityLabel={`${item.watchers.toLocaleString()} watched`} style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Icon name="person-outline" size={11} color="#FFFFFF" /><Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700", textShadowColor: "#000000", textShadowRadius: 3 }}>{item.watchers.toLocaleString()}</Text></View>
          : <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Icon name="person-outline" size={11} color="#FFFFFF" /><Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700", textShadowColor: "#000000", textShadowRadius: 3 }}>{item.ratingCount.toLocaleString()}</Text></View>}
        </View><MyTitleColumn mine={mine} /></View>
      </LinearGradient></View>
      <View style={{ paddingHorizontal: 9, paddingTop: 8, paddingBottom: 9, gap: 4, backgroundColor: c.background }}><Text numberOfLines={2} style={[s.cardTitle, { fontSize: 13, lineHeight: 17 }]}>{item.title}</Text>{!!cardMetaLine(item, showYear, 2, t) && <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{cardMetaLine(item, showYear, 2, t)}</Text>}</View>
    </HoldPressable>;
});

/** Layout and scroll props every Explore list shares. */
export type ExploreListLayout = {
  style: ViewStyle;
  contentContainerStyle: ViewStyle;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollEventThrottle: number;
  keyboardShouldPersistTaps: "handled";
  initialNumToRender: number;
  maxToRenderPerBatch: number;
  updateCellsBatchingPeriod: number;
  windowSize: number;
  removeClippedSubviews: boolean;
};

export function exploreListLayout(paddingTop: number, paddingBottom: number, onScroll: ExploreListLayout["onScroll"]): ExploreListLayout {
  return {
    style: { flex: 1 },
    contentContainerStyle: { paddingHorizontal: 20, paddingTop, paddingBottom },
    onScroll, scrollEventThrottle: 16, keyboardShouldPersistTaps: "handled",
    // A narrow window keeps few posters in memory; clipping subviews is left off, it can leave images blank on Android.
    initialNumToRender: 8, maxToRenderPerBatch: 6, updateCellsBatchingPeriod: 40, windowSize: 5,
    removeClippedSubviews: false,
  };
}

/** Seasonal and Charts titles: adaptive poster grid, or one row each, as a virtualized list. */
export function RankedList({ items, view, personalRatings, usePersonalRatings = false, scoreOverride, showRank = true, showYear = true, showWatchers = false, header, empty, layout, listRef, refreshControl }: {
  items: ChartAnime[]; view: "List" | "Cards"; personalRatings?: Map<number, number>; usePersonalRatings?: boolean;
  /** A score for each title, in place of the community's: the viewer's Persona's average, when the list is sorted by it. A title not in it shows none. */
  scoreOverride?: ReadonlyMap<number, number>;
  showRank?: boolean; showYear?: boolean; showWatchers?: boolean;
  header: ReactNode; empty: ReactNode; layout: ExploreListLayout; listRef?: Ref<unknown>; refreshControl?: ReactElement<RefreshControlProps>;
}) {
  const { columns, width: posterWidth } = usePosterGrid(2);
  const openPoster = usePosterQuickAction();
  const openAction = useCallback((item: ChartAnime) => {
    openPoster?.(item, personalRatings?.get(item.id) ?? item.score ?? undefined);
  }, [openPoster, personalRatings]);
  const cards = view === "Cards";
  // Any rated title shows its score, as its page does: the community score is already blended with site-average
  // ratings, so a title with few ratings sits near the average instead of showing a wild number.
  const scoreOf = (item: ChartAnime) => scoreOverride ? scoreOverride.get(item.id) : usePersonalRatings ? personalRatings?.get(item.id) : item.ratingCount > 0 ? item.community : undefined;
  return <Reanimated.FlatList<ChartAnime> showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} key={cards ? "cards-" + columns : view} ref={listRef as never} {...layout} data={items} refreshControl={refreshControl} numColumns={cards ? columns : 1}
    columnWrapperStyle={cards ? { gap: POSTER_GRID_GAP, marginBottom: POSTER_GRID_GAP } : undefined}
    extraData={scoreOverride ?? (usePersonalRatings ? personalRatings : null)}
    keyExtractor={(item) => String(item.id)}
    renderItem={({ item, index }) => cards
      ? <RankedCard item={item} index={index} score={scoreOf(item)} showRank={showRank} showYear={showYear} showWatchers={showWatchers} posterWidth={posterWidth} onHold={openAction} />
      : <RankedRow item={item} index={index} score={scoreOf(item)} showRank={showRank} showYear={showYear} onHold={openAction} />}
    ListHeaderComponent={<View style={{ gap: 8, paddingBottom: 20 }}>{header}</View>}
    ListEmptyComponent={<View>{empty}</View>} />;
}
