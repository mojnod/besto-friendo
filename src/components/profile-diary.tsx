import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { useUI } from "../design/ui";
import { heavy } from "../design/fonts";
import { haptic } from "../design/haptics";
import type { Anime, MediaKind } from "../data/anime";
import { messageOf } from "../data/error-message";
import { kindOf } from "../data/media-words";
import { fetchListActivityPage, historyFromActivity, type HistoryEntry } from "../data/title-history";
import { CoverImage } from "./cover-image";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { InlineSpinner } from "./loading-spinner";

type DiaryEntry = HistoryEntry & { media: Anime };
type DiaryDay = { key: string; date: Date; entries: DiaryEntry[] };
type MediaFilter = "all" | MediaKind;
type ActivityFilter = "all" | "episode" | "completed" | "started" | "dropped";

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

function FilterChips<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const { c } = useUI();
  return <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
    {options.map((option) => {
      const selected = value === option.key;
      return <Pressable
        key={option.key}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${option.label}`}
        accessibilityState={{ selected }}
        hitSlop={{ top: 5, bottom: 5 }}
        onPress={() => { if (!selected) { haptic("step"); onChange(option.key); } }}
        style={({ pressed }) => ({
          minHeight: 34,
          paddingHorizontal: 12,
          borderRadius: 17,
          justifyContent: "center",
          borderWidth: 1,
          borderColor: selected ? c.accent : c.border,
          backgroundColor: selected ? c.accentSoft : c.surface,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Text style={{ color: selected ? c.accent : c.text, fontSize: 12, fontWeight: selected ? "800" : "600" }}>{option.label}</Text>
      </Pressable>;
    })}
  </View>;
}

const dayKeyOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
const weekdayLabel = new Intl.DateTimeFormat("en", { weekday: "short" });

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
  const { c, s } = useUI();
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (next: number) => {
    setLoading(true); setError("");
    try {
      const result = await fetchListActivityPage(userId, next);
      const rows = result.rows.flatMap(({ row, media }) => {
        const entry = media ? historyFromActivity(row, media.kind === "manga") : null;
        return entry && media ? [{ ...entry, media }] : [];
      });
      setEntries((current) => next === 1 ? rows : [...current, ...rows.filter((row) => !current.some((old) => old.id === row.id))]);
      setPage(next); setHasMore(result.hasMore); setLoaded(true);
    } catch (cause) { setError(messageOf(cause, "Your diary could not be loaded.")); }
    finally { setLoading(false); }
  }, [userId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first page loads on open and on refresh, as the other profile tabs do.
  useEffect(() => { void load(1); }, [load, refreshKey]);

  const filtered = useMemo(() => entries.filter((entry) =>
    (mediaFilter === "all" || kindOf(entry.media) === mediaFilter) &&
    (activityFilter === "all" || entry.kind === activityFilter),
  ), [entries, mediaFilter, activityFilter]);

  // A month heading over the first day of each month.
  const days = useMemo(() => groupByDay(filtered).map((day, index, all) => {
    const label = monthLabel.format(day.date);
    return { ...day, header: index === 0 || monthLabel.format(all[index - 1].date) !== label ? label : null };
  }), [filtered]);
  return <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 4 }}>
    <View style={{ gap: 8, marginBottom: 8 }}>
      <FilterChips label="Media filter" options={MEDIA_FILTERS} value={mediaFilter} onChange={setMediaFilter} />
      <FilterChips label="Activity filter" options={ACTIVITY_FILTERS} value={activityFilter} onChange={setActivityFilter} />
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
    {!!error && <Pressable onPress={() => void load(loaded ? page + 1 : 1)} style={{ paddingVertical: 12 }}><Text style={s.small}>{error}</Text><Text style={s.link}>Try Again</Text></Pressable>}
    {loaded && !error && !days.length && <Text style={[s.small, { paddingVertical: 12 }]}>
      {entries.length ? "No entries match the current filter." : "Nothing logged yet. Episodes and chapters you log show up here, day by day."}
    </Text>}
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
    {hasMore && loaded && entries.length > 0 && <Pressable accessibilityRole="button" disabled={loading} onPress={() => void load(page + 1)} style={{ minHeight: 48, justifyContent: "center", alignItems: "center" }}>{loading ? <InlineSpinner /> : <Text style={s.link}>Show More</Text>}</Pressable>}
  </View>;
}
