import { useRef } from "react";
import { CoverImage } from "./cover-image";
import { router } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { GestureDetector, type GestureType } from "react-native-gesture-handler";
import type { Anime } from "../data/anime";
import { useCatalogData, useLibraryData } from "../data/app-data";
import { displayScore } from "../data/score-format";
import { useUI } from "../design/ui";
import { usePosterQuickAction } from "./poster-quick-actions";
import { dragLockHandlers, sidewaysScrollerGesture } from "../design/drag-lock";

export type ProfilePoster = { id: string | number; title: string; cover?: string | null; score?: number | null };

export function ProfilePosterRow({
  items,
  fixed = false,
  showScore = false,
  scoreOnPoster = false,
  showRank = false,
  accessibilityPrefix = "Open",
  pageSwipeGesture,
}: {
  items: ProfilePoster[];
  fixed?: boolean;
  showScore?: boolean;
  scoreOnPoster?: boolean;
  showRank?: boolean;
  accessibilityPrefix?: string;
  pageSwipeGesture?: GestureType;
}) {
  const { c, s } = useUI();
  const { catalog } = useCatalogData();
  const { library } = useLibraryData();
  const openQuickAction = usePosterQuickAction();
  const longPressTriggered = useRef(false);
  function actionAnime(item: ProfilePoster): Anime | null {
    const id = Number(item.id);
    if (!Number.isFinite(id)) return null;
    const existing = library.find((anime) => anime.id === id) ?? catalog.find((anime) => anime.id === id);
    if (existing) return existing;
    const title = item.title.trim() || `Anime ${id}`;
    return { id, title, subtitle: "", episodes: 0, watched: 0, score: item.score ?? null, community: 0, color: c.surface, motif: title.slice(0, 1) || "?", description: "", season: "Winter", genres: [], status: null, cover: item.cover ?? undefined };
  }
  const visible = fixed ? items.slice(0, 4) : items;
  const tiles = visible.map((item, index) => <Pressable
    key={item.id}
    accessibilityRole="link"
    accessibilityLabel={`${accessibilityPrefix} ${item.title}${showScore && item.score != null ? `, rated ${displayScore(item.score)}` : ""}`}
    accessibilityHint="Long press for rating, watchlist, and other actions"
    delayLongPress={350}
    onPressIn={() => { longPressTriggered.current = false; }}
    onLongPress={() => { longPressTriggered.current = true; const anime = actionAnime(item); if (anime) openQuickAction?.(anime); }}
    onPress={() => { if (longPressTriggered.current) { longPressTriggered.current = false; return; } router.push(`/anime/${item.id}`); }}
    style={({ pressed }) => ({ width: fixed ? "22%" : 78, gap: showScore && !scoreOnPoster ? 5 : 0, opacity: pressed ? 0.68 : 1 })}
  >
    <View style={{ width: "100%", aspectRatio: 0.70, borderRadius: 8, overflow: "hidden", backgroundColor: c.surface }}>
      {item.cover
        ? <CoverImage uri={item.cover} width={100} accessibilityLabel={`${item.title} poster`} style={{ width: "100%", height: "100%" }} />
        : <View accessibilityLabel={`${item.title} poster unavailable`} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><Text style={[s.small, { color: c.muted }]}>{item.title.slice(0, 1)}</Text></View>}
      {showScore && scoreOnPoster && item.score != null && <View style={{ position: "absolute", bottom: 5, alignSelf: "center", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: "#090A0DDB" }}><Text style={{ color: c.artworkAccent ?? c.accent, fontSize: 11, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{displayScore(item.score)}</Text></View>}
      {showRank && <View style={{ position: "absolute", top: 4, left: 4, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "#090A0DDB" }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "900" }}>{index + 1}</Text></View>}
    </View>
    {showScore && !scoreOnPoster && item.score != null && <Text numberOfLines={1} style={[s.small, { color: c.accent, fontWeight: "800", textAlign: "center", fontVariant: ["tabular-nums"] }]}>{displayScore(item.score)}</Text>}
  </Pressable>);

  // Empty places keep a short row's posters where they sit in a full row of four, from the left edge.
  if (fixed) return <View style={{ flexDirection: "row", justifyContent: "center", gap: 8 }}>
    {tiles}
    {Array.from({ length: Math.max(0, 4 - visible.length) }, (_, index) => <View key={`empty-${index}`} style={{ width: "22%" }} />)}
  </View>;
  const row = <ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 9, paddingRight: 8 }}>{tiles}</ScrollView>;
  return pageSwipeGesture
    ? <GestureDetector gesture={sidewaysScrollerGesture(pageSwipeGesture)}>{row}</GestureDetector>
    : row;
}
