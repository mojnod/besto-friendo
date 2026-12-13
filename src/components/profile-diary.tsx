import { useStrings } from "../data/languages";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Icon, useUI } from "../design/ui";
import { heavy } from "../design/fonts";
import { haptic } from "../design/haptics";
import type { Anime, MediaKind } from "../data/anime";
import { messageOf } from "../data/error-message";
import { kindOf } from "../data/media-words";
import { fetchListActivityPage, historyFromActivity, type HistoryEntry } from "../data/title-history";
import { CoverImage } from "./cover-image";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { InlineSpinner } from "./loading-spinner";
import { SheetModal } from "./sheet-modal";

type DiaryEntry = HistoryEntry & { media: Anime };
type DiaryDay = { key: string; date: Date; entries: DiaryEntry[] };
type MediaFilter = "all" | MediaKind;
type ActivityFilter = "all" | "episode" | "completed" | "started" | "dropped";
type DatePreset = "all" | "today" | "7d" | "this-month" | "last-month" | "this-year";
type DateFilter = { kind: "preset"; preset: DatePreset } | { kind: "month"; year: number; month: number };

const MEDIA_FILTERS: readonly { key: MediaFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "anime", label: "Anime" },
  { key: "manga", label: "Manga" },
];

const ACTIVITY_FILTERS: readonly { key: ActivityFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "episode", label: "Progress" },
  { key: "completed", label: "Completed" },
  { key: "started", label: "Started" },
  { key: "dropped", label: "Dropped" },
];

const DATE_PRESETS: readonly { key: DatePreset; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "this-month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "this-year", label: "This year" },
];

const ALL_TIME: DateFilter = { kind: "preset", preset: "all" };

const dayKeyOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
const shortMonthLabel = new Intl.DateTimeFormat("en", { month: "short", year: "numeric" });
const weekdayLabel = new Intl.DateTimeFormat("en", { weekday: "short" });

function dateFilterBounds(filter: DateFilter, now = new Date()): { since?: number; until?: number } | undefined {
  if (filter.kind === "month") {
    const start = Math.floor(new Date(filter.year, filter.month, 1).getTime() / 1000);
    const end = Math.floor(new Date(filter.year, filter.month + 1, 1).getTime() / 1000);
    return { since: start - 1, until: end };
  }
  switch (filter.preset) {
    case "all": return undefined;
    case "today": {
      const start = Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000);
      return { since: start - 1 };
    }
    case "7d": {
      const start = Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime() / 1000);
      return { since: start - 1 };
    }
    case "this-month": {
      const start = Math.floor(new Date(now.getFullYear(), now.getMonth(), 1).getTime() / 1000);
      return { since: start - 1 };
    }
    case "last-month": {
      const start = Math.floor(new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime() / 1000);
      const end = Math.floor(new Date(now.getFullYear(), now.getMonth(), 1).getTime() / 1000);
      return { since: start - 1, until: end };
    }
    case "this-year": {
      const start = Math.floor(new Date(now.getFullYear(), 0, 1).getTime() / 1000);
      return { since: start - 1 };
    }
  }
}

function dateFilterLabel(filter: DateFilter): string {
  if (filter.kind === "month") return shortMonthLabel.format(new Date(filter.year, filter.month, 1));
  return DATE_PRESETS.find((option) => option.key === filter.preset)?.label ?? "All time";
}

function dateFilterKey(filter: DateFilter): string {
  return filter.kind === "month" ? `month:${filter.year}-${filter.month}` : `preset:${filter.preset}`;
}

function SheetChips<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T | null;
  onChange: (next: T) => void;
}) {
  const t = useStrings();
  const { c } = useUI();
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
    {options.map((option) => {
      const selected = value === option.key;
      return <Pressable
        key={option.key}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${option.label}`}
        accessibilityState={{ selected }}
        onPress={() => { if (!selected) { haptic("step"); onChange(option.key); } }}
        style={({ pressed }) => ({
          minHeight: 40,
          paddingHorizontal: 13,
          borderRadius: 20,
          justifyContent: "center",
          borderWidth: 1,
          borderColor: selected ? c.accent : c.border,
          backgroundColor: selected ? c.accentSoft : c.surface,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ color: selected ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>{t(option.label)}</Text>
      </Pressable>;
    })}
  </View>;
}

/** Entries grouped by the phone's calendar day, newest first, keeping AniList's order inside a day. */
function groupByDay(entries: DiaryEntry[]): DiaryDay[] {
  const days: DiaryDay[] = [];
  for (const entry of entries) {
    const date = new Date(entry.at);
    const key = dayKeyOf(date);
    const last = days.at(-1);
    if (last?.key === key) last.entries.push(entry);
    else days.push({ key, date, entries: [entry] });
  }
  return days;
}

/**
 * The member's diary: what they watched and read, day by day, from their AniList list activity (episodes and chapters
 * logged, starts, finishes and drops). "Plans to watch" says nothing about watching, so it is left out.
 */
export function ProfileDiary({ userId, refreshKey }: { userId: string; refreshKey: number }) {
  const t = useStrings();
  const { c, s } = useUI();
  const { bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>(ALL_TIME);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const dateKey = dateFilterKey(dateFilter);

  const load = useCallback(async (next: number, targetDate: DateFilter) => {
    const run = ++generation.current;
    setLoading(true); setError("");
    if (next === 1) setLoaded(false);
    try {
      const result = await fetchListActivityPage(userId, next, dateFilterBounds(targetDate));
      if (run !== generation.current) return;
      const rows = result.rows.flatMap(({ row, media }) => {
        const entry = media ? historyFromActivity(row, media.kind === "manga") : null;
        return entry && media ? [{ ...entry, media }] : [];
      });
      setEntries((current) => next === 1 ? rows : [...current, ...rows.filter((row) => !current.some((old) => old.id === row.id))]);
      setPage(next); setHasMore(result.hasMore); setLoaded(true);
    } catch (cause) {
      if (run === generation.current) setError(messageOf(cause, "Your diary could not be loaded."));
    } finally {
      if (run === generation.current) setLoading(false);
    }
  }, [userId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads page 1 on open, refresh, and date-range change.
  useEffect(() => { void load(1, dateFilter); }, [load, refreshKey, dateFilter]);

  const filtered = useMemo(() => entries.filter((entry) =>
    (mediaFilter === "all" || kindOf(entry.media) === mediaFilter) &&
    (activityFilter === "all" || entry.kind === activityFilter),
  ), [entries, mediaFilter, activityFilter]);

  const activeFilters = Number(mediaFilter !== "all") + Number(activityFilter !== "all") + Number(dateKey !== "preset:all");
  const activeTags = useMemo(() => {
    const tags: { key: string; label: string; clear: () => void }[] = [];
    if (mediaFilter !== "all") {
      const label = MEDIA_FILTERS.find((item) => item.key === mediaFilter)?.label ?? mediaFilter;
      tags.push({ key: "media", label, clear: () => setMediaFilter("all") });
    }
    if (activityFilter !== "all") {
      const label = ACTIVITY_FILTERS.find((item) => item.key === activityFilter)?.label ?? activityFilter;
      tags.push({ key: "activity", label, clear: () => setActivityFilter("all") });
    }
    if (dateKey !== "preset:all") {
      tags.push({ key: "date", label: dateFilterLabel(dateFilter), clear: () => setDateFilter(ALL_TIME) });
    }
    return tags;
  }, [mediaFilter, activityFilter, dateFilter, dateKey]);

  const now = new Date();
  const pickerYear = dateFilter.kind === "month" ? dateFilter.year : now.getFullYear();
  const pickerMonth = dateFilter.kind === "month" ? dateFilter.month : now.getMonth();
  const canStepForward = pickerYear < now.getFullYear() || (pickerYear === now.getFullYear() && pickerMonth < now.getMonth());
  const stepMonth = (delta: number) => {
    const next = new Date(pickerYear, pickerMonth + delta, 1);
    if (next.getFullYear() > now.getFullYear() || (next.getFullYear() === now.getFullYear() && next.getMonth() > now.getMonth())) return;
    haptic("step");
    setDateFilter({ kind: "month", year: next.getFullYear(), month: next.getMonth() });
  };
  const resetFilters = () => {
    haptic("step");
    setMediaFilter("all");
    setActivityFilter("all");
    setDateFilter(ALL_TIME);
  };

  // A month heading over the first day of each month.
  const days = useMemo(() => groupByDay(filtered).map((day, index, all) => {
    const label = monthLabel.format(day.date);
    return { ...day, header: index === 0 || monthLabel.format(all[index - 1].date) !== label ? label : null };
  }), [filtered]);

  return <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 4 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Diary Filters"
        accessibilityState={{ expanded: filtersOpen, selected: activeFilters > 0 }}
        onPress={() => setFiltersOpen(true)}
        style={({ pressed }) => ({
          minHeight: 38,
          paddingHorizontal: 13,
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
          borderRadius: 19,
          backgroundColor: activeFilters ? c.accentSoft : c.surface,
          borderWidth: 1,
          borderColor: activeFilters ? c.accent : c.border,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Icon name="funnel-outline" size={15} color={activeFilters ? c.accent : c.muted} />
        <Text style={{ color: activeFilters ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>
          {t("Filters")}{activeFilters ? ` · ${activeFilters}` : ""}
        </Text>
      </Pressable>
      {activeTags.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: "center" }} style={{ flex: 1 }}>
          {activeTags.map((tag) => (
            <Pressable
              key={tag.key}
              accessibilityRole="button"
              accessibilityLabel={`Clear ${tag.label} filter`}
              onPress={() => { haptic("step"); tag.clear(); }}
              style={({ pressed }) => ({
                minHeight: 34,
                paddingLeft: 11,
                paddingRight: 8,
                borderRadius: 17,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                backgroundColor: c.surface,
                borderWidth: 1,
                borderColor: c.border,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text style={{ color: c.text, fontSize: 12, fontWeight: "600" }}>{t(tag.label)}</Text>
              <Icon name="close" size={13} color={c.muted} />
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
    {!loaded && !error && <LoadingGroup label="Loading your diary" style={{ gap: 18 }}>
      {[0, 1, 2].map((row) => <View key={row} style={{ flexDirection: "row", gap: 14 }}>
        <SkeletonBlock style={{ width: 40, height: 44, borderRadius: 10 }} sweepOffset={row * 0.1} />
        <View style={{ flex: 1, gap: 10 }}>
          {[0, 1].map((line) => <View key={line} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <SkeletonBlock style={{ width: 38, height: 54, borderRadius: 6 }} sweepOffset={row * 0.1} />
            <View style={{ flex: 1, gap: 6 }}><SkeletonBlock style={{ width: "70%", height: 13, borderRadius: 6 }} /><SkeletonBlock style={{ width: "40%", height: 11, borderRadius: 6 }} /></View>
          </View>)}
        </View>
      </View>)}
    </LoadingGroup>}
    {!!error && <Pressable onPress={() => void load(loaded ? page + 1 : 1, dateFilter)} style={{ paddingVertical: 12 }}><Text style={s.small}>{error}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>}
    {loaded && !error && !days.length && <View style={{ paddingVertical: 12, gap: 8 }}>
      <Text style={s.small}>
        {activeFilters > 0 ? t("No entries match the current filters.") : t("Nothing logged yet. Episodes and chapters you log show up here, day by day.")}
      </Text>
      {activeFilters > 0 && <Pressable accessibilityRole="button" onPress={resetFilters} style={{ alignSelf: "flex-start" }}><Text style={s.link}>{t("Clear filters")}</Text></Pressable>}
    </View>}
    {days.map((day) => {
      return <View key={day.key} style={{ gap: 10 }}>
        {day.header && <Text accessibilityRole="header" style={[s.sectionTitle, { marginTop: 14, marginBottom: 2 }]}>{day.header}</Text>}
        <View style={{ flexDirection: "row", gap: 14, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
          <View accessible accessibilityLabel={day.date.toDateString()} style={{ width: 40, alignItems: "center", paddingTop: 2 }}>
            <Text style={{ color: c.text, fontSize: 22, lineHeight: 26, ...heavy(), fontVariant: ["tabular-nums"] }}>{day.date.getDate()}</Text>
            <Text style={[s.small, { fontSize: 11, textTransform: "uppercase" }]}>{weekdayLabel.format(day.date)}</Text>
          </View>
          <View style={{ flex: 1, gap: 10 }}>
            {day.entries.map((entry) => <Pressable key={entry.id} accessibilityRole="link" accessibilityLabel={`${entry.media.title}: ${entry.label}`} onPress={() => router.push(`/anime/${entry.media.id}`)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: 38, height: 54, borderRadius: 6, overflow: "hidden", backgroundColor: c.surface }}>
                <CoverImage uri={entry.media.cover} width={38} style={{ width: "100%", height: "100%" }} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={1} style={{ color: c.text, fontSize: 14, fontWeight: "700" }}>{entry.media.title}</Text>
                <Text numberOfLines={1} style={[s.small, { color: entry.kind === "completed" ? c.accent : entry.kind === "dropped" ? c.muted : s.small.color, fontWeight: entry.kind === "completed" ? "700" : "400" }]}>{entry.label}</Text>
              </View>
            </Pressable>)}
          </View>
        </View>
      </View>;
    })}
    {hasMore && loaded && entries.length > 0 && <Pressable accessibilityRole="button" disabled={loading} onPress={() => void load(page + 1, dateFilter)} style={{ minHeight: 48, justifyContent: "center", alignItems: "center" }}>{loading ? <InlineSpinner /> : <Text style={s.link}>{t("Show More")}</Text>}</Pressable>}
    <SheetModal visible={filtersOpen} onClose={() => setFiltersOpen(false)} closeLabel="Close diary filters" grabber>
      <View style={{ maxHeight: height * 0.85, paddingTop: 24, paddingBottom: Math.max(bottom, 16), borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: c.background }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 12 }}>
          <Text accessibilityRole="header" style={s.sectionTitle}>{t("Diary Filters")}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Reset diary filters" onPress={resetFilters} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}>
            <Text style={{ color: c.accent, fontWeight: "700", fontSize: 14 }}>{t("Reset")}</Text>
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 20 }}>
          <View style={{ gap: 10 }}>
            <Text accessibilityRole="header" style={s.cardTitle}>{t("Date")}</Text>
            <SheetChips
              label="Date range"
              options={DATE_PRESETS}
              value={dateFilter.kind === "preset" ? dateFilter.preset : null}
              onChange={(preset) => setDateFilter({ kind: "preset", preset })}
            />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: dateFilter.kind === "month" ? c.accent : c.border }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => stepMonth(-1)} hitSlop={8} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}>
                <Icon name="chevron-back" size={18} color={c.text} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Filter by ${monthLabel.format(new Date(pickerYear, pickerMonth, 1))}`}
                onPress={() => { haptic("step"); setDateFilter({ kind: "month", year: pickerYear, month: pickerMonth }); }}
                style={{ flex: 1, alignItems: "center", justifyContent: "center", minHeight: 38 }}
              >
                <Text style={{ color: dateFilter.kind === "month" ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>
                  {monthLabel.format(new Date(pickerYear, pickerMonth, 1))}
                </Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Next month" disabled={!canStepForward} onPress={() => stepMonth(1)} hitSlop={8} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center", opacity: canStepForward ? 1 : 0.35 }}>
                <Icon name="chevron-forward" size={18} color={c.text} />
              </Pressable>
            </View>
          </View>
          <View style={{ gap: 10 }}>
            <Text accessibilityRole="header" style={s.cardTitle}>{t("Media")}</Text>
            <SheetChips label="Media filter" options={MEDIA_FILTERS} value={mediaFilter} onChange={setMediaFilter} />
          </View>
          <View style={{ gap: 10 }}>
            <Text accessibilityRole="header" style={s.cardTitle}>{t("Activity")}</Text>
            <SheetChips label="Activity filter" options={ACTIVITY_FILTERS} value={activityFilter} onChange={setActivityFilter} />
          </View>
        </ScrollView>
        <Pressable accessibilityRole="button" accessibilityLabel="Done filtering diary" onPress={() => setFiltersOpen(false)} style={({ pressed }) => ({ minHeight: 46, marginHorizontal: 20, marginTop: 20, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: c.accentFill ?? c.accent, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ color: c.accentText, fontSize: 14, fontWeight: "800" }}>
            {loading && !loaded ? t("Loading…") : t(filtered.length === 1 ? "Show {n} entry" : "Show {n} entries").replace("{n}", filtered.length.toLocaleString())}
          </Text>
        </Pressable>
      </View>
    </SheetModal>
  </View>;
}
