import { useLanguages, useStrings } from "../data/languages";
import { memo, useCallback, useMemo, useState, type ReactNode, type Ref } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import Reanimated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { GestureDetector, type GestureType } from "react-native-gesture-handler";
import { router } from "expo-router";
import { localTime, type ScheduleEntry } from "../data/airing-schedule";
import { scheduleCalendarMetrics, scheduleCalendarRows, type CalendarDay, type CalendarRow } from "../data/schedule-calendar";
import { dragLockHandlers, sidewaysScrollerGesture } from "../design/drag-lock";
import { useUI } from "../design/ui";
import { CoverImage } from "./cover-image";
import type { ExploreListLayout } from "./explore-lists";

type Metrics = ReturnType<typeof scheduleCalendarMetrics>;
type FollowState = "plan" | "watching";
const SchedulePoster = memo(function SchedulePoster({ entry, state, metrics }: { entry: ScheduleEntry; state?: FollowState; metrics: Metrics }) {
  const { c } = useUI();
  const time = localTime(entry.at);
  return <Pressable accessibilityRole="link" accessibilityLabel={`${entry.title}, ${entry.episode ? `episode ${entry.episode}, ` : ""}${time}${entry.projected ? ", estimated time" : ""}${entry.aired ? ", aired" : ""}${state === "watching" ? ", watching" : state === "plan" ? ", planned" : ""}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(entry.id) } })}
    style={({ pressed }) => ({ width: metrics.columnWidth, height: metrics.posterHeight, borderRadius: 6, overflow: "hidden", backgroundColor: c.surface, opacity: (entry.aired ? 0.45 : 1) * (pressed ? 0.7 : 1) })}>
    <CoverImage uri={entry.cover} width={metrics.columnWidth} style={{ width: metrics.columnWidth, height: metrics.posterHeight }} />
    <View style={{ position: "absolute", left: 3, bottom: 3, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 3, backgroundColor: c.hero }}>
      <Text style={{ color: c.heroText, fontSize: 10, lineHeight: 12, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{entry.projected ? "~" : ""}{time}</Text>
    </View>
    {entry.episode != null && <View style={{ position: "absolute", right: 3, top: 3, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 3, backgroundColor: c.hero }}><Text style={{ color: c.heroText, fontSize: 10, lineHeight: 12, fontWeight: "700" }}>{entry.episode}</Text></View>}
  </Pressable>;
});

function ScheduleDayHeading({ day, metrics }: { day: CalendarDay; metrics: Metrics }) {
  const { locale } = useLanguages();
  const date = new Date(day.key + "T12:00:00");
  const t = useStrings();
  const { c, s } = useUI();
  return <View accessible accessibilityRole="header" accessibilityLabel={`${day.today ? t("Today") + ", " : ""}${date.toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric" })}, ${t("{n} airings").replace("{n}", String(day.items.length))}`} style={{ width: metrics.columnWidth, height: metrics.headerHeight, paddingHorizontal: 4, gap: 2, borderBottomWidth: day.today ? 2 : 0, borderBottomColor: c.accent }}>
    <Text numberOfLines={1} style={{ color: day.today ? c.accent : c.text, fontSize: 12, lineHeight: 16, fontWeight: "700" }}>{day.today ? t("Today") : date.toLocaleDateString(locale, { weekday: "short" })}</Text>
    <Text numberOfLines={1} style={[s.small, { fontSize: 11, lineHeight: 14 }]}>{date.toLocaleDateString(locale, { month: "short", day: "numeric" })}</Text>
  </View>;
}

/** A short calendar inside Today: the page owns vertical scrolling; this board only scrolls between days. */
export function ScheduleCalendarPreview({ days, followed, pageSwipeGesture }: {
  days: CalendarDay[]; followed: ReadonlyMap<number, FollowState>; pageSwipeGesture: GestureType;
}) {
  const t = useStrings();
  const { c, s } = useUI();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(Math.min(620, windowWidth - 40));
  const metrics = useMemo(() => scheduleCalendarMetrics(width + 40, days.length, fontScale), [width, days.length, fontScale]);
  const horizontalGesture = useMemo(() => sidewaysScrollerGesture(pageSwipeGesture), [pageSwipeGesture]);
  return <View onLayout={(event) => { if (event.nativeEvent.layout.width > 0) setWidth(event.nativeEvent.layout.width); }}>
    <GestureDetector gesture={horizontalGesture}><Reanimated.ScrollView horizontal {...dragLockHandlers} nestedScrollEnabled directionalLockEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: metrics.gap }}>
      {days.map((day) => <View key={day.key} style={{ width: metrics.columnWidth, gap: metrics.gap }}>
        <ScheduleDayHeading day={day} metrics={metrics} />
        {day.items.slice(0, 2).map((entry) => <SchedulePoster key={`${entry.id}@${entry.at}`} entry={entry} state={followed.get(entry.id)} metrics={metrics} />)}
        {!day.items.length && <View style={{ height: metrics.posterHeight, borderRadius: 6, backgroundColor: c.surface, padding: 12, justifyContent: "center" }}><Text style={[s.small, { fontSize: 12, textAlign: "center" }]}>{t("No airings")}</Text></View>}
        {day.items.length > 2 && <Text style={[s.small, { fontSize: 11 }]}>{t("+{n} more").replace("{n}", String(day.items.length - 2))}</Text>}
      </View>)}
    </Reanimated.ScrollView></GestureDetector>
  </View>;
}

/** Poster-only days share a horizontally scrolling board with comfortable page gutters. */
/** Its pull to refresh is the caller's (PullToRefresh around it). */
export function ScheduleCalendar({ days, followed, listRef, layout, pageSwipeGesture, header }: {
  days: CalendarDay[]; followed: ReadonlyMap<number, FollowState>; listRef?: Ref<unknown>; layout: ExploreListLayout;
  pageSwipeGesture: GestureType; header?: ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const metrics = useMemo(() => scheduleCalendarMetrics(width, days.length, fontScale), [width, days.length, fontScale]);
  const rows = useMemo(() => scheduleCalendarRows(days), [days]);
  const horizontalOffset = useSharedValue(0);
  const horizontalScroll = useAnimatedScrollHandler((event) => { horizontalOffset.value = event.contentOffset.x; });
  // This only follows horizontal movement, so the controls remain reachable at every day and scroll vertically.
  const controlsPosition = useAnimatedStyle(() => ({ transform: [{ translateX: horizontalOffset.value }] }));
  const [controlsHeight, setControlsHeight] = useState(0);
  const horizontalGesture = useMemo(() => sidewaysScrollerGesture(pageSwipeGesture), [pageSwipeGesture]);
  const renderRow = useCallback(({ item }: { item: CalendarRow }) => <View style={{ height: metrics.rowHeight, flexDirection: "row", gap: metrics.gap }}>
    {item.entries.map((entry, index) => entry ? <SchedulePoster key={`${entry.id}@${entry.at}`} entry={entry} state={followed.get(entry.id)} metrics={metrics} /> : <View key={days[index].key} style={{ width: metrics.columnWidth }} />)}
  </View>, [metrics, followed, days]);
  return <View style={layout.style}>
    <GestureDetector gesture={horizontalGesture}><Reanimated.ScrollView horizontal {...dragLockHandlers} nestedScrollEnabled directionalLockEnabled showsHorizontalScrollIndicator={false} style={{ flex: 1, marginHorizontal: metrics.edgePadding }} contentContainerStyle={{ height: "100%" }} onScroll={horizontalScroll} scrollEventThrottle={16}>
      <Reanimated.FlatList<CalendarRow> ref={listRef as never} style={{ width: Math.max(metrics.calendarWidth, metrics.boardWidth + metrics.edgePadding), height: "100%" }} data={rows}
        nestedScrollEnabled directionalLockEnabled showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        onScroll={layout.onScroll} scrollEventThrottle={layout.scrollEventThrottle}
        initialNumToRender={5} maxToRenderPerBatch={3} windowSize={5} removeClippedSubviews={false}
        contentContainerStyle={{ paddingTop: layout.contentContainerStyle.paddingTop, paddingBottom: layout.contentContainerStyle.paddingBottom, paddingRight: metrics.edgePadding }}
        keyExtractor={(row) => row.key} renderItem={renderRow}
        getItemLayout={(_data, index) => ({ length: metrics.rowHeight, offset: Number(layout.contentContainerStyle.paddingTop ?? 0) + controlsHeight + metrics.headerHeight + index * metrics.rowHeight, index })}
        ListHeaderComponent={<View>
          <Reanimated.View onLayout={(event) => setControlsHeight(event.nativeEvent.layout.height)} style={[{ width: metrics.calendarWidth }, controlsPosition]}>{header}</Reanimated.View>
          <View style={{ height: metrics.headerHeight, flexDirection: "row", gap: metrics.gap }}>
            {days.map((day) => <ScheduleDayHeading key={day.key} day={day} metrics={metrics} />)}
          </View>
        </View>} />
    </Reanimated.ScrollView></GestureDetector>
  </View>;
}
