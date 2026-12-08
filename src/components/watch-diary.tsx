import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { diaryMonth, groupDiaryDays, groupDiaryShows, loadWatchDiary, shiftDiaryMonth, type DiaryEntry, type DiaryShowDay } from "../data/watch-diary";
import { watchDiaryCache, watchDiaryKey } from "../data/watch-diary-cache";
import { formatBucketScore } from "../data/rating-buckets";
import { Icon, useUI } from "../design/ui";
import { CoverImage } from "./cover-image";
import { DiaryEntrySheet } from "./diary-entry-sheet";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { KindSwitch } from "./kind-switch";
import type { MediaKind } from "../data/anime";

const dateLabel = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: "UTC" });
const NO_ENTRIES: DiaryEntry[] = [];

/** Owner-only diary. Focus keeps fresh months; older months refresh behind their held entries. */
export function WatchDiary({ userId, active, refreshKey = 0 }: { userId: string; active: boolean; refreshKey?: number }) {
  const { c, s } = useUI();
  const [month, setMonth] = useState(() => diaryMonth());
  const [retry, setRetry] = useState(0);
  const [shown, setShown] = useState(30);
  const [options, setOptions] = useState<DiaryShowDay | null>(null);
  const [kind, setKind] = useState<MediaKind>("anime");
  const cacheKey = watchDiaryKey(userId, month);
  const saved = watchDiaryCache.useEntry(cacheKey);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const retried = useRef(0);
  const key = `${cacheKey}:${refreshKey}:${retry}`;
  useEffect(() => {
    if (!active) return;
    let current = true;
    const force = retried.current !== retry;
    retried.current = retry;
    const request = () => loadWatchDiary(userId, month);
    void (force ? watchDiaryCache.load(cacheKey, request) : watchDiaryCache.get(cacheKey, request))
      .catch(() => { if (current) setErrorKey(key); });
    return () => { current = false; };
  }, [userId, month, cacheKey, key, retry, active]);
  const failed = !saved && errorKey === key;
  const ready = Boolean(saved) || failed;
  const all = saved?.value ?? NO_ENTRIES;
  // Anime and manga keep separate diaries, like the Library; the counts show once the month has answered.
  const entries = useMemo(() => all.filter((entry) => (entry.mediaKind ?? "anime") === kind), [all, kind]);
  const kindCounts = useMemo(() => {
    if (!ready || failed) return undefined;
    const shows = groupDiaryShows(all);
    return { anime: shows.filter((card) => card.mediaKind !== "manga").length, manga: shows.filter((card) => card.mediaKind === "manga").length };
  }, [all, ready, failed]);
  const cards = useMemo(() => groupDiaryShows(entries), [entries]);
  const days = useMemo(() => groupDiaryDays(cards.slice(0, shown)), [cards, shown]);
  const currentMonth = diaryMonth();
  function changeMonth(value: string) { setMonth(value); setShown(30); }
  return <View style={{ gap: 16 }}>
    <KindSwitch value={kind} counts={kindCounts} onChange={(next) => { setKind(next); setShown(30); }} />
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous diary month" disabled={month === "0001-01"} onPress={() => changeMonth(shiftDiaryMonth(month, -1))} style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}><Icon name="chevron-back" size={19} /></Pressable>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[s.cardTitle, { flex: 1, textAlign: "center" }]}>{dateLabel(`${month}-01`, { month: "long", year: "numeric" })}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Next diary month" accessibilityState={{ disabled: month >= currentMonth }} disabled={month >= currentMonth} onPress={() => changeMonth(shiftDiaryMonth(month, 1))} style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: c.surface, opacity: month >= currentMonth ? 0.35 : pressed ? 0.7 : 1 })}><Icon name="chevron-forward" size={19} /></Pressable>
    </View>
    {(month !== currentMonth || (ready && !failed)) && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Text accessibilityLiveRegion="polite" style={[s.small, { flex: 1 }]}>{ready && !failed ? `${cards.length.toLocaleString()} ${cards.length === 1 ? "entry" : "entries"} this month` : ""}</Text>
      {month !== currentMonth && <Pressable accessibilityRole="button" accessibilityLabel="Go to current diary month" onPress={() => changeMonth(currentMonth)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>This month</Text></Pressable>}
    </View>}
    {!ready ? <DiarySkeleton active={active} /> : failed ? <View style={{ gap: 8 }}>
      <Text accessibilityRole="alert" style={s.body}>Could not load your diary.</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Retry loading diary" onPress={() => setRetry((value) => value + 1)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>Try Again</Text></Pressable>
    </View> : !entries.length ? <View style={{ padding: 20, gap: 10, borderRadius: 16, backgroundColor: c.surface }}>
      <Icon name="calendar-outline" size={28} color={c.accent} />
      <Text style={s.cardTitle}>No activity this month</Text>
      <Text style={s.body}>{kind === "manga" ? "Log chapters, add reading dates or rate a manga to see it here." : "Log episodes, add watch dates or rate a show to see it here."} Older entries appear when they have recorded dates.</Text>
    </View> : <>
      {days.map((group) => <View key={group.day} style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={[s.cardTitle, { color: c.muted, fontSize: 13 }]}>{dateLabel(group.day, { weekday: "long", month: "short", day: "numeric" })}</Text>
        {group.entries.map((entry) => <DiaryRow key={entry.id} entry={entry} onOptions={setOptions} />)}
      </View>)}
      {shown < cards.length && <Pressable accessibilityRole="button" accessibilityLabel="Show more diary activity" onPress={() => setShown((value) => value + 30)} style={({ pressed }) => ({ minHeight: 48, borderRadius: 24, backgroundColor: c.surface, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}><Text style={s.link}>Show more</Text></Pressable>}
    </>}
    {/* Deleting reloads the month at once, so the card shows what is left. */}
    <DiaryEntrySheet card={options} onClose={() => setOptions(null)} onChanged={() => setRetry((value) => value + 1)} />
  </View>;
}

function DiarySkeleton({ active }: { active: boolean }) {
  const { c } = useUI();
  return <LoadingGroup label="Loading your diary" active={active} style={{ gap: 10 }}>
    <SkeletonBlock style={{ width: "39%", height: 14, borderRadius: 5 }} />
    {[0, 1].map((entry) => <View key={entry} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, backgroundColor: c.surface }}>
      <SkeletonBlock style={{ width: 49, height: 70, borderRadius: 6, backgroundColor: c.background }} />
      <View style={{ flex: 1, gap: 7 }}>
        <SkeletonBlock sweepOffset={61} style={{ width: "81%", height: 13, borderRadius: 5, backgroundColor: c.background }} />
        <SkeletonBlock sweepOffset={61} style={{ width: "63%", height: 10, borderRadius: 4, backgroundColor: c.background }} />
        <SkeletonBlock sweepOffset={61} style={{ width: "31%", height: 9, borderRadius: 4, backgroundColor: c.background }} />
      </View>
      <SkeletonBlock sweepOffset={260} style={{ width: 18, height: 5, borderRadius: 3, backgroundColor: c.background }} />
    </View>)}
  </LoadingGroup>;
}

function activityScore(entry: DiaryEntry): string {
  const rating = entry.kind === "rated" || entry.kind === "rating";
  return rating && entry.to != null ? `${entry.from != null ? `${formatBucketScore(entry.from)} → ` : ""}${formatBucketScore(entry.to)}` : "";
}

function DiaryRow({ entry, onOptions }: { entry: DiaryShowDay; onOptions: (entry: DiaryShowDay) => void }) {
  const { c, s } = useUI();
  const time = entry.dateOnly ? "" : new Date(entry.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const summary = entry.activities.map((activity) => `${activity.label}${activityScore(activity) ? ` ${activityScore(activity)}` : ""}${activity.imported ? " (Imported)" : ""}`).join("; ");
  return <Pressable accessibilityRole="link" accessibilityLabel={`${entry.title}, ${summary}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(entry.animeId) } })} onLongPress={() => onOptions(entry)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
    <View style={{ width: 49, height: 70, borderRadius: 6, overflow: "hidden", backgroundColor: c.background }}>{entry.cover && <CoverImage uri={entry.cover} width={49} style={{ width: "100%", height: "100%" }} />}</View>
    <View style={{ flex: 1, gap: 5 }}>
      <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14 }]}>{entry.title}</Text>
      {entry.activities.map((activity) => <View key={activity.id} style={{ flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
        <Icon name={activity.kind === "rated" || activity.kind === "rating" ? "star" : activity.kind === "completed" ? "checkmark-circle-outline" : activity.kind === "started" ? "play-outline" : entry.mediaKind === "manga" ? "book-outline" : "tv-outline"} size={14} color={c.accent} />
        <Text style={[s.small, { color: c.text, flexShrink: 1 }]}>{activity.label}</Text>
        {!!activityScore(activity) && <Text style={{ color: c.accent, fontSize: 13, fontWeight: "800" }}>{activityScore(activity)}</Text>}
        {activity.imported && <Text style={s.small}>Imported</Text>}
      </View>)}
      {!!time && <Text style={s.small}>{time}</Text>}
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${entry.title} diary entry`} onPress={() => onOptions(entry)} hitSlop={6}
      style={({ pressed }) => ({ width: 36, height: 44, marginRight: -6, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
      <Icon name="ellipsis-vertical" size={17} color={c.muted} />
    </Pressable>
  </Pressable>;
}
