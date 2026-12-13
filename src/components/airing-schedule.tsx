import { useLanguages, useStrings } from "../data/languages";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { PullToRefresh } from "./pull-to-refresh";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import Reanimated from "react-native-reanimated";
import { fetchWeeklySchedule, groupByLocalDay, localTime, type ScheduleEntry } from "../data/airing-schedule";
import { scheduleCalendarDays } from "../data/schedule-calendar";
import { loadScheduleView, saveScheduleView, type ScheduleView } from "../data/schedule-preferences";
import type { GestureType } from "react-native-gesture-handler";
import { CHROME_TAB_BAR_HEIGHT } from "../design/scroll-chrome";
import { Icon, useUI } from "../design/ui";
import type { ExploreListLayout } from "./explore-lists";
import { ScheduleCalendar } from "./schedule-calendar";
import { FadeImage } from "./fade-image";

type Row = { type: "day"; key: string; label: string } | { type: "show"; key: string; entry: ScheduleEntry };

const ScheduleRow = memo(function ScheduleRow({ entry, state }: { entry: ScheduleEntry; state: "plan" | "watching" | undefined }) {
  const t = useStrings();
  const { c, s } = useUI();
  const time = localTime(entry.at);
  return <Pressable accessibilityRole="link" accessibilityLabel={`${entry.title}${entry.episode ? `, episode ${entry.episode}` : ""}, ${time}${entry.projected ? ", estimated time" : ""}${entry.aired ? ", aired" : ""}${state === "watching" ? ", you are watching" : state === "plan" ? ", on your watchlist" : ""}`}
    onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(entry.id) } })}
    style={({ pressed }) => ({ minHeight: 76, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, opacity: (entry.aired ? 0.5 : 1) * (pressed ? 0.7 : 1) })}>
    <Text style={{ width: 66, color: c.text, fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{entry.projected ? "~ " : ""}{time}</Text>
    <FadeImage source={entry.cover ? { uri: entry.cover } : undefined} contentFit="cover" accessibilityLabel={`${entry.title} poster`} style={{ width: 44, height: 62, borderRadius: 8, backgroundColor: c.surface }} />
    <View style={{ flex: 1, gap: 3 }}>
      <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14, lineHeight: 18 }]}>{entry.title}</Text>
      <Text style={[s.small, { fontSize: 12 }]}>{entry.episode ? t("Episode {n}").replace("{n}", String(entry.episode)) + (entry.total ? " / " + entry.total : "") : t("New episode")}{entry.aired ? " · " + t("Aired") : ""}{state ? " · " + t(state === "watching" ? "Watching" : "Planned") : ""}</Text>
    </View>
  </Pressable>;
});

/**
 * The coming week of airing shows by day, in the member's own time zone. It is its own list, not the season's: it reads
 * every show with an episode coming out, whatever season the show belongs to.
 */
export function AiringSchedule({ listRef, layout, header, pageSwipeGesture, calendarRequest = 0 }: { listRef?: Ref<unknown>; layout: ExploreListLayout; header?: ReactNode; pageSwipeGesture: GestureType; calendarRequest?: number }) {
  const { locale } = useLanguages();
  const t = useStrings();
  const { c, s } = useUI();
  const [state, setState] = useState<{ entries: ScheduleEntry[]; at: number; followed: Map<number, "plan" | "watching"> } | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const [view, setView] = useState<ScheduleView>(calendarRequest > 0 ? "Week" : "List");
  const viewChanged = useRef(false);
  const request = useRef({ serial: 0 });

  const load = useCallback((force = false) => {
    const serial = ++request.current.serial;
    return fetchWeeklySchedule(undefined, force).then((result) => {
      if (serial === request.current.serial) { setState({ ...result, at: Date.now() }); setFailed(false); }
    }).catch(() => { if (serial === request.current.serial) setFailed(true); })
      .finally(() => { if (serial === request.current.serial) setRefreshing(false); });
  }, []);
  useEffect(() => {
    const requests = request.current;
    void load();
    return () => { requests.serial++; };
  }, [load]);
  useEffect(() => {
    let active = true;
    // A calendar link opens Week for this visit without replacing the member's saved view.
    if (calendarRequest > 0) {
      viewChanged.current = true;
      queueMicrotask(() => { if (active) setView("Week"); });
      return () => { active = false; };
    }
    void loadScheduleView().then((value) => { if (active && !viewChanged.current) setView(value); });
    return () => { active = false; };
  }, [calendarRequest]);
  const refresh = useCallback(() => { setRefreshing(true); void load(true); }, [load]);
  const entries = useMemo(() => !state ? [] : followingOnly ? state.entries.filter((entry) => state.followed.has(entry.id)) : state.entries, [state, followingOnly]);
  const days = useMemo(() => state ? groupByLocalDay(entries, state.at) : [], [state, entries]);
  const calendarDays = useMemo(() => state ? scheduleCalendarDays(entries, state.at) : [], [state, entries]);

  const rows = useMemo<Row[]>(() => {
    if (!state) return [];
    const out: Row[] = [];
    for (const day of days) {
      if (!day.items.length) continue;
      out.push({ type: "day", key: `day-${day.key}`, label: day.label });
      for (const entry of day.items) out.push({ type: "show", key: `${day.key}-${entry.id}-${entry.at}`, entry });
    }
    return out;
  }, [state, days]);

  const canFilter = Boolean(state && state.followed.size);
  const controls = <View style={{ gap: 8, paddingBottom: 20 }}>
    <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
      {header}
      <Pressable accessibilityRole="switch" accessibilityLabel={t("Calendar view")} accessibilityState={{ checked: view === "Week" }} accessibilityValue={{ text: view === "Week" ? "Weekly calendar" : "Schedule list" }}
        accessibilityHint={view === "Week" ? "Switch to schedule list" : "Switch to weekly calendar"}
        onPress={() => { const next = view === "List" ? "Week" : "List"; viewChanged.current = true; setView(next); void saveScheduleView(next); }}
        hitSlop={4} style={({ pressed }) => ({ width: 68, height: 36, padding: 2, borderRadius: 18, flexDirection: "row", backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
        <View pointerEvents="none" style={{ position: "absolute", left: 2, top: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: c.accentSoft, transform: [{ translateX: view === "Week" ? 32 : 0 }] }} />
        <View pointerEvents="none" style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}><Icon name="list-outline" size={16} color={view === "List" ? c.accent : c.muted} /></View>
        <View pointerEvents="none" style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}><Icon name="calendar-outline" size={16} color={view === "Week" ? c.accent : c.muted} /></View>
      </Pressable>
      <View style={{ flex: 1 }} />
      {canFilter && <Pressable accessibilityRole="button" accessibilityLabel={t("Following")} accessibilityState={{ selected: followingOnly }} onPress={() => setFollowingOnly((value) => !value)} hitSlop={4} style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", backgroundColor: followingOnly ? c.accentSoft : c.surface, opacity: pressed ? 0.65 : 1 })}><Text style={[s.small, { color: followingOnly ? c.accent : c.text, fontWeight: "700" }]}>{t("Following")}</Text></Pressable>}
    </View>
    {failed && state && <Text accessibilityRole="alert" style={s.small}>{t("Could not refresh. Showing the last loaded schedule.")}</Text>}
  </View>;
  const empty = state == null && !failed ? "Loading the schedule…" : failed && !state ? "The schedule could not be loaded. Pull down to try again." : followingOnly ? "None of the shows you follow air in the next 7 days." : "No episodes are scheduled in the next 7 days.";
  if (view === "Week" && state) return <PullToRefresh refreshing={refreshing} onRefresh={refresh} indicatorTop={CHROME_TAB_BAR_HEIGHT}><ScheduleCalendar days={calendarDays} followed={state.followed} listRef={listRef} layout={layout} pageSwipeGesture={pageSwipeGesture}
    header={<>{controls}{!entries.length && <Text style={s.small}>{t(empty)}</Text>}</>} /></PullToRefresh>;
  return <PullToRefresh refreshing={refreshing} onRefresh={refresh} indicatorTop={CHROME_TAB_BAR_HEIGHT}><Reanimated.FlatList<Row> showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} ref={listRef as never} {...layout} data={rows}
    keyExtractor={(row) => row.key}
    renderItem={({ item }) => item.type === "day"
      ? <Text accessibilityRole="header" style={{ color: c.muted, fontSize: 12, fontWeight: "800", letterSpacing: 0.4, paddingTop: 16, paddingBottom: 2 }}>{item.label === "Today" || item.label === "Tomorrow" ? t(item.label) : new Date(item.key.slice(4) + "T12:00:00").toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" })}</Text>
      : <ScheduleRow entry={item.entry} state={state?.followed.get(item.entry.id)} />}
    ListHeaderComponent={controls}
    ListEmptyComponent={<Text accessibilityRole={failed && !state ? "alert" : undefined} style={s.small}>{t(empty)}</Text>} /></PullToRefresh>;
}
