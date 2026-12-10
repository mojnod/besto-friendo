import { useState } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { TasteInsights } from "../data/taste-insights";
import { dateWatchOnFinishDay } from "../data/recap-undated";
import { Icon, useUI } from "../design/ui";
import { CoverImage } from "./cover-image";
import { InlineSpinner } from "./loading-spinner";
import { SheetModal } from "./sheet-modal";

type Undated = TasteInsights["undated"][number];

const finishedOn = (row: Undated, timeZone: string) => new Date(row.added_at).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone });

/** Above the recap, one slim line: how many finished titles it left out for having no watch dates, and the way to fix it. */
export function RecapUndatedPrompt({ count, onOpen }: { count: number; onOpen: () => void }) {
  const { c, s } = useUI();
  const shows = count === 1 ? "1 show" : `${count} shows`;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${shows} not in this recap: no watch dates. Add dates`} onPress={onOpen}
    style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
    <Icon name="calendar-outline" size={16} color={c.accent} />
    <Text numberOfLines={1} style={[s.small, { flex: 1, color: c.text }]}>{shows} missing watch dates</Text>
    <Text style={{ color: c.accent, fontSize: 13, fontWeight: "800" }}>Add dates</Text>
    <Icon name="chevron-forward" size={14} color={c.accent} />
  </Pressable>;
}

/**
 * The titles a recap left out for having no watch dates. Each one either opens Quick Log to add when it was watched,
 * or takes the day it was marked finished as its watch date, for titles that really were watched that day.
 */
export function RecapUndatedSheet({ rows, userId, timeZone, visible, onClose, onDated }: {
  rows: readonly Undated[];
  userId: string;
  timeZone: string;
  visible: boolean;
  onClose: () => void;
  /** After closing, when any title was dated here, so the recap reloads. */
  onDated: () => void;
}) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [dated, setDated] = useState<number[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  const remaining = rows.filter((row) => !dated.includes(row.mal_id));
  const close = () => {
    if (busy != null) return;
    if (dated.length) onDated();
    setDated([]); setError("");
    onClose();
  };
  const sameDay = (row: Undated) => {
    if (busy != null) return;
    setBusy(row.mal_id); setError("");
    void dateWatchOnFinishDay(userId, row.mal_id, row.added_at, timeZone).then(
      () => setDated((list) => [...list, row.mal_id]),
      (cause: unknown) => setError(cause instanceof Error ? cause.message : "Those dates could not be saved. Try again."),
    ).finally(() => setBusy(null));
  };
  const addDates = (row: Undated) => {
    if (busy != null) return;
    if (dated.length) onDated();
    setDated([]); setError("");
    onClose();
    setTimeout(() => router.push({ pathname: "/quick-log", params: { id: String(row.mal_id) } }), 140);
  };

  return <SheetModal visible={visible} onClose={close} closeLabel="Close watch dates" grabber>
    <View style={{ maxHeight: height * 0.85, backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20, paddingBottom: insets.bottom + 12 }}>
      <View style={{ paddingHorizontal: 20, gap: 6, paddingBottom: 12 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>Add watch dates</Text>
        <Text style={s.small}>These were marked finished without saying when you watched them, so the recap leaves them out rather than counting them on the day you added them.</Text>
        {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error }]}>{error}</Text>}
      </View>
      <FlatList
        data={remaining}
        keyExtractor={(row) => String(row.mal_id)}
        extraData={busy}
        initialNumToRender={10}
        windowSize={5}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 4 }}
        ListEmptyComponent={<Text style={[s.body, { paddingVertical: 16 }]}>All dated. Close this to see them in your recap.</Text>}
        renderItem={({ item: row }) => <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64 }}>
          <View style={{ width: 36, height: 51, borderRadius: 5, overflow: "hidden", backgroundColor: c.background }}>{row.cover_image && <CoverImage uri={row.cover_image} width={36} style={{ width: "100%", height: "100%" }} />}</View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14 }]}>{row.title}</Text>
            <Text style={s.small}>Marked finished {finishedOn(row, timeZone)}</Text>
          </View>
          {busy === row.mal_id ? <InlineSpinner color={c.muted} label={`Saving dates for ${row.title}`} /> : <>
            <Pressable accessibilityRole="button" accessibilityLabel={`Watched ${row.title} on ${finishedOn(row, timeZone)}`} disabled={busy != null} onPress={() => sameDay(row)} hitSlop={4}
              style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: 10, borderRadius: 10, justifyContent: "center", backgroundColor: c.background, opacity: busy != null ? 0.5 : pressed ? 0.7 : 1 })}>
              <Text style={{ color: c.text, fontSize: 12, fontWeight: "800" }}>That day</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Add watch dates for ${row.title}`} disabled={busy != null} onPress={() => addDates(row)} hitSlop={4}
              style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: 10, borderRadius: 10, justifyContent: "center", backgroundColor: c.accentSoft, opacity: busy != null ? 0.5 : pressed ? 0.7 : 1 })}>
              <Text style={{ color: c.accent, fontSize: 12, fontWeight: "800" }}>Dates</Text>
            </Pressable>
          </>}
        </View>}
      />
    </View>
  </SheetModal>;
}
