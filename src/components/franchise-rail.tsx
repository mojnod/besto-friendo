import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { CoverImage } from "./cover-image";
import { MyTitleOverlay } from "./my-title-tag";
import { fetchFranchise, peekFranchise, type FranchiseEntry } from "../data/franchise";
import { dragLockHandlers } from "../design/drag-lock";
import { useUI } from "../design/ui";

const POSTER_WIDTH = 96;
const GAP = 10;

/**
 * Every season and film of the anime's franchise, in order, as the website's title page shows them.
 * The one being viewed is outlined and the row opens scrolled to it. Renders nothing for a title
 * that stands alone.
 */
export function FranchiseRail({ malId }: { malId: number }) {
  const { c, s } = useUI();
  const [result, setResult] = useState<{ id: number; entries: FranchiseEntry[] } | null>(() => { const held = peekFranchise(malId); return held ? { id: malId, entries: held } : null; });
  const scroller = useRef<ScrollView>(null);
  useEffect(() => {
    let active = true;
    void fetchFranchise(malId).then((entries) => { if (active) setResult({ id: malId, entries }); }).catch(() => { if (active) setResult({ id: malId, entries: [] }); });
    return () => { active = false; };
  }, [malId]);
  const entries = result?.id === malId ? result.entries : [];
  const currentIndex = entries.findIndex((entry) => entry.id === malId);
  // Start with the current season in view rather than always at season one.
  useEffect(() => {
    if (currentIndex > 1) scroller.current?.scrollTo({ x: Math.max(0, (currentIndex - 1) * (POSTER_WIDTH + GAP)), animated: false });
  }, [currentIndex, entries.length]);
  if (entries.length < 2) return null;

  return <View style={{ gap: 12 }}>
    <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>Franchise</Text>
      <Text style={s.small}>{entries.length} titles</Text>
    </View>
    <ScrollView ref={scroller} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: GAP }}>
      {entries.map((entry) => {
        const current = entry.id === malId;
        const meta = [entry.year, entry.episodes ? `${entry.episodes} ep` : null].filter(Boolean).join(" · ");
        return <Pressable key={entry.id} accessibilityRole={current ? "text" : "link"} accessibilityLabel={`${entry.label ? `${entry.label}: ` : ""}${entry.title}${current ? ", this title" : ""}`} disabled={current} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(entry.id) } })} style={({ pressed }) => ({ width: POSTER_WIDTH, gap: 5, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ width: POSTER_WIDTH, height: 137, borderRadius: 10, overflow: "hidden", backgroundColor: c.surface, borderWidth: 2, borderColor: current ? c.accent : "transparent" }}>
            {entry.cover ? <CoverImage uri={entry.cover} width={POSTER_WIDTH} style={{ width: "100%", height: "100%" }} /> : <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.muted, fontSize: 26, fontWeight: "800" }}>{entry.title[0]}</Text></View>}
            <MyTitleOverlay animeId={entry.id} scoreSize={13} />
          </View>
          {!!entry.label && <Text numberOfLines={1} style={[s.small, { fontSize: 11, fontWeight: "800", color: current ? c.accent : c.text }]}>{entry.label}</Text>}
          <Text numberOfLines={2} style={[s.small, { fontSize: 11, lineHeight: 14, color: c.text }]}>{entry.title}</Text>
          {!!meta && <Text numberOfLines={1} style={[s.small, { fontSize: 10 }]}>{meta}</Text>}
        </Pressable>;
      })}
    </ScrollView>
  </View>;
}
