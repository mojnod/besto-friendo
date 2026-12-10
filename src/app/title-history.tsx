import { useCallback, useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Reanimated from "react-native-reanimated";
import { auth } from "../data/auth";
import { loadTitleHistory, type HistoryEntry } from "../data/title-history";
import { subscribeQuickLogChanges } from "../data/quick-log";
import { LoadingSpinner } from "../components/loading-spinner";
import { useChromeScroll, useRegisterScrollToTop, useScrollChromeActions } from "../design/scroll-chrome";
import { Button, Heading, Icon, useUI } from "../design/ui";

const ICONS: Record<HistoryEntry["kind"], "star" | "swap-vertical-outline" | "play-outline" | "checkmark-circle-outline" | "close-circle-outline" | "heart" | "heart-outline" | "tv-outline"> = {
  rated: "star", rating: "swap-vertical-outline", started: "play-outline", completed: "checkmark-circle-outline",
  dropped: "close-circle-outline", liked: "heart", unliked: "heart-outline", episode: "tv-outline",
};

const stamp = (at: string) => {
  const date = new Date(at);
  const old = Date.now() - date.getTime() > 31_536_000_000;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", ...(old ? { year: "numeric" } : {}), hour: "numeric", minute: "2-digit" });
};

/** One title's history for its owner, from their AniList list activity: status changes and logged episodes, newest first. */
export default function TitleHistory() {
  const { id, title } = useLocalSearchParams<{ id?: string; title?: string }>();
  const { c, s } = useUI();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const retry = useRef<(() => void) | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    let request = 0;
    setEntries(null); setFailed(false);
    const load = async () => {
      const current = ++request;
      const valid = () => active && request === current;
      try {
        const malId = Number(id);
        if (!Number.isInteger(malId) || malId <= 0) { if (valid()) setEntries([]); return; }
        const { data: { session }, error } = await auth.getSession();
        if (error) throw error;
        if (!session) { if (valid()) setEntries([]); return; }
        const rows = await loadTitleHistory(session.user.id, malId);
        if (valid()) { setEntries(rows); setFailed(false); }
      } catch { if (valid()) { setFailed(true); setEntries([]); } }
    };
    retry.current = () => { setEntries(null); setFailed(false); void load(); };
    const unsubscribe = subscribeQuickLogChanges((_userId, malId) => { if (malId === Number(id)) void load(); });
    void load();
    return () => { active = false; retry.current = null; unsubscribe(); };
  }, [id]));

  const chrome = useScrollChromeActions();
  const onScroll = useChromeScroll();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<HistoryEntry>>(null);
  useRegisterScrollToTop((animated) => listRef.current?.scrollToOffset({ offset: 0, animated }));

  const total = entries?.length ?? 0;

  return <Reanimated.FlatList<HistoryEntry>
    ref={listRef as never}
    data={entries ?? []}
    keyExtractor={(item) => item.id}
    initialNumToRender={12}
    windowSize={5}
    showsVerticalScrollIndicator={false}
    showsHorizontalScrollIndicator={false}
    style={s.page}
    contentContainerStyle={[s.pageContent, { gap: 0 }, chrome && { paddingTop: insets.top + 70, paddingBottom: 118 + insets.bottom }]}
    onScroll={onScroll}
    scrollEventThrottle={16}
    keyboardShouldPersistTaps="handled"
    ListHeaderComponent={<View style={{ paddingBottom: 20 }}><Heading title={title ? String(title) : "History"} /></View>}
    ListEmptyComponent={entries == null ? <LoadingSpinner label="Loading history" minHeight={120} /> : failed ? <View style={{ gap: 12 }}><Text accessibilityRole="alert" style={s.body}>Could not load your history.</Text><Button title="Try Again" onPress={() => retry.current?.()} /></View>
      : <Text style={s.body}>Nothing yet. Episodes and status changes you log show here; AniList does not keep a record of score changes.</Text>}
    renderItem={({ item: entry, index }) => {
      const up = entry.from != null && entry.to != null && entry.to > entry.from;
      const down = entry.from != null && entry.to != null && entry.to < entry.from;
      return <View style={{ flexDirection: "row", gap: 12, minHeight: 56, opacity: entry.undone ? 0.5 : 1 }}>
        <View style={{ width: 28, alignItems: "center" }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: c.surface }}>
            <Icon name={ICONS[entry.kind]} size={15} color={entry.kind === "rated" || entry.kind === "rating" ? c.accent : c.muted} />
          </View>
          {index < total - 1 && <View style={{ flex: 1, width: 1, backgroundColor: c.border, marginVertical: 2 }} />}
        </View>
        <View style={{ flex: 1, paddingBottom: 14, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Text style={s.cardTitle}>{entry.label}</Text>
            {entry.kind === "rating" && entry.from != null && entry.to != null && <Text style={{ color: up ? c.accent : c.muted, fontWeight: "800", fontSize: 15 }}>{`${entry.from} → ${entry.to}${up ? " ↑" : down ? " ↓" : ""}`}</Text>}
            {entry.kind === "rated" && entry.to != null && <Text style={{ color: c.accent, fontWeight: "800", fontSize: 15 }}>{entry.to}</Text>}
            {entry.imported && <Text style={s.small}>Imported</Text>}
            {entry.undone && <Text style={s.small}>Undone</Text>}
          </View>
          <Text style={s.small}>{entry.dateOnly ? new Date(entry.at.slice(0, 10) + "T12:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : stamp(entry.at)}</Text>
        </View>
      </View>;
    }}
  />;
}
