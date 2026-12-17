import { useStrings } from "../data/languages";
import { FilterMenu, Progress } from "./app-ui";
import { hiddenGems } from "../data/hidden-gems";
import { activeRatingFilterCount, COUNTRY_NAMES, filterRatingTitles, NO_RATING_FILTERS, ratingFilterOptions, RATING_FILTER_KEYS } from "../data/rating-filters";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { GestureDetector, type GestureType } from "react-native-gesture-handler";
import { router } from "expo-router";
import type { Anime, MediaKind } from "../data/anime";
import { dragLockHandlers, sidewaysScrollerGesture } from "../design/drag-lock";
import { type PersonStat, type StatRow, type UserMediaStats } from "../data/anilist/user-stats";
import { paintProfileStats, peekProfileStats, takeProfileRefresh } from "../data/profile-cache";
import { SERIES_COLORS, withAlpha } from "../data/chart-colors";
import { ACTIVITY_WEEKS, HEAT_LEVEL_ALPHA, heatLevel, heatReadout } from "../data/heat-grid";
import { kindOf, wordsFor } from "../data/media-words";
import { activityStreaks, calendarWeeks, ratingBands, statuses as STATUS_COLORS } from "../data/profile-stats";
import { displayScore, snapScore, useScoreFormat } from "../data/score-format";
import { messageOf } from "../data/error-message";
import { useTheme } from "../design/theme";
import { Icon, Section, useUI } from "../design/ui";
import { CoverImage } from "./cover-image";
import { HeatGrid, type HeatCell } from "./heat-grid";
import { KindSwitch } from "./kind-switch";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { ProfilePosterRow, type ProfilePoster } from "./profile-poster-row";
import { ProfileRatingDistribution } from "./profile-stats";
import { ShowMore, SplitBar, StatGrid, StatsChapter } from "./recap-sections";

const MAX_RATING_POSTERS = 40;

/** AniList's list statuses, in the colours the rest of the app gives them. */
const STATUS_KEYS: Record<string, typeof STATUS_COLORS[number]["key"]> = { CURRENT: "watching", REPEATING: "watching", COMPLETED: "completed", PAUSED: "on_hold", DROPPED: "dropped", PLANNING: "planned" };
function statusLabel(status: string, kind: MediaKind) {
  const words = wordsFor(kind);
  return status === "CURRENT" ? words.watching : status === "PLANNING" ? words.planned : status === "REPEATING" ? (kind === "manga" ? "Rereading" : "Rewatching")
    : status === "COMPLETED" ? "Completed" : status === "PAUSED" ? "On hold" : status === "DROPPED" ? "Dropped" : status;
}

const formatDays = (minutes: number) => (minutes / 1440).toFixed(1);

/**
 * The profile's Analytics tab: AniList's own statistics (what its profile Stats page shows) told in the chapters the old
 * analytics used: Overview, How You Rate, What You Watch, How You Watch. Rating charts and the "most" lists come from
 * the member's list itself, already loaded for the profile; everything else is AniList's.
 */
export function ProfileStatsTab({ userId, library, libraryLoading, own, name, active, pageSwipeGesture }: { userId: string; library: Anime[]; libraryLoading: boolean; own: boolean; name: string; active: boolean; pageSwipeGesture?: GestureType }) {
  const t = useStrings();
  const { c, s } = useUI();
  const [kind, setKind] = useState<MediaKind>("anime");
  const words = wordsFor(kind);
  const key = `${userId}:${kind}`;
  // The stats saved from the last visit are on screen at once; AniList's answer replaces them.
  const [state, setState] = useState<{ key: string; stats: UserMediaStats | null; error: string } | null>(() => {
    const saved = peekProfileStats(userId, kind);
    return saved === undefined ? null : { key, stats: saved, error: "" };
  });
  const load = useCallback((force = false) => {
    let current = true;
    void paintProfileStats(userId, kind, (stats) => { if (current) setState({ key, stats, error: "" }); }, force || takeProfileRefresh(userId, kind === "manga" ? "stats:manga" : "stats:anime")).catch(
      // A saved copy already on screen stays there; the error only shows when there is nothing to show.
      (cause: unknown) => { if (current) setState((previous) => previous?.key === key && !previous.error ? previous : { key, stats: null, error: messageOf(cause, "These stats could not be loaded.") }); },
    );
    return () => { current = false; };
  }, [userId, kind, key]);
  useEffect(() => { if (active) return load(); }, [active, load]);
  const loaded = state?.key === key ? state : null;
  const titles = useMemo(() => library.filter((anime) => kindOf(anime) === kind), [library, kind]);


  const openRecap = (mode: "season" | "year") => router.push({ pathname: "/insights", params: own ? { mode } : { mode, userId } } as never);
  return <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 14 }}>
    <View style={{ flexDirection: "row", gap: 10 }}>
      {([["season", "Season Recap", "leaf-outline"], ["year", "Year in Anime", "calendar-outline"]] as const).map(([mode, label, icon]) => <Pressable key={mode} accessibilityRole="button" accessibilityLabel={`Open ${own ? "your" : `${name}'s`} ${label}`} onPress={() => openRecap(mode)}
        style={({ pressed }) => ({ flex: 1, minHeight: 52, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, backgroundColor: c.surface, opacity: pressed ? 0.75 : 1 })}>
        <Icon name={icon} size={18} color={c.accent} />
        <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 13, fontWeight: "800" }}>{t(label)}</Text>
        <Icon name="chevron-forward" size={15} color={c.muted} />
      </Pressable>)}
    </View>
    <KindSwitch value={kind} onChange={setKind} />
    {!loaded ? <StatsSkeleton active={active} />
      : loaded.error ? <Pressable accessibilityRole="button" onPress={() => { setState(null); load(true); }}><Text accessibilityRole="alert" style={s.body}>{t(loaded.error)}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>
        : !loaded.stats ? <Text style={s.body}>{t("AniList has no stats for this member.")}</Text>
          : loaded.stats.count === 0 && !titles.length ? <Text style={s.body}>{t(`No ${words.noun} in this library yet.`)}</Text>
            : <StatsBody key={key} stats={loaded.stats} titles={titles} libraryLoading={libraryLoading} subject={name} own={own} active={active} pageSwipeGesture={pageSwipeGesture} />}
    {!!loaded && !loaded.error && <Text style={[s.small, { fontSize: 11, color: withAlpha(c.muted, 0.9) }]}>{t("Stats from AniList, which updates them every few hours.")}</Text>}
  </View>;
}

function StatsSkeleton({ active }: { active: boolean }) {
  return <LoadingGroup label="Loading stats" active={active} style={{ gap: 12 }}>
    <SkeletonBlock style={{ width: "55%", height: 22, borderRadius: 6, marginTop: 18 }} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {[0, 1, 2, 3].map((cell) => <SkeletonBlock key={cell} style={{ flexGrow: 1, flexBasis: "46%", height: 84, borderRadius: 16 }} />)}
    </View>
    <SkeletonBlock style={{ width: "100%", height: 12, borderRadius: 6 }} />
    <SkeletonBlock style={{ width: "45%", height: 22, borderRadius: 6, marginTop: 18 }} />
    <SkeletonBlock style={{ width: "100%", height: 160, borderRadius: 12 }} />
  </LoadingGroup>;
}

function StatsBody({ stats, titles, libraryLoading, subject, own, active, pageSwipeGesture }: { stats: UserMediaStats; titles: Anime[]; libraryLoading: boolean; subject: string; own: boolean; active: boolean; pageSwipeGesture?: GestureType }) {
  const t = useStrings();
  const { c, s } = useUI();
  const { dark } = useTheme();
  const seriesColors = dark ? SERIES_COLORS.dark : SERIES_COLORS.light;
  const kind = stats.kind;
  const words = wordsFor(kind);
  const [more, setMore] = useState<Record<"rate" | "taste" | "watch", boolean>>({ rate: false, taste: false, watch: false });
  const toggleMore = (chapter: "rate" | "taste" | "watch") => setMore((open) => ({ ...open, [chapter]: !open[chapter] }));
  const [rating, setRating] = useState<number | null>(null);
  const format = useScoreFormat();
  const [gridWidth, setGridWidth] = useState(0);
  const [dayReadout, setDayReadout] = useState<string | null>(null);

  // --- Overview: AniList's totals and its status split.
  const statusRows = stats.statuses.filter((row) => row.count > 0).map((row) => {
    const color = STATUS_COLORS.find((item) => item.key === STATUS_KEYS[row.status])?.color ?? "#858A94";
    return { key: row.status, label: statusLabel(row.status, kind), count: row.count, color };
  });
  const overview = kind === "anime" ? [
    { value: stats.count.toLocaleString(), label: t("Anime") },
    { value: formatDays(stats.minutes), label: t("Days watched") },
    { value: stats.units.toLocaleString(), label: t("Episodes watched") },
    { value: stats.meanScore?.toFixed(1) ?? "—", label: t("Mean score"), detail: stats.standardDeviation != null ? t("Spread ±{n}").replace("{n}", stats.standardDeviation.toFixed(1)) : undefined },
  ] : [
    { value: stats.count.toLocaleString(), label: t("Manga") },
    { value: stats.units.toLocaleString(), label: t("Chapters read") },
    { value: stats.volumes.toLocaleString(), label: t("Volumes read") },
    { value: stats.meanScore?.toFixed(1) ?? "—", label: t("Mean score"), detail: stats.standardDeviation != null ? t("Spread ±{n}").replace("{n}", stats.standardDeviation.toFixed(1)) : undefined },
  ];

  // --- How You Rate: from the list itself, so a bar can open the titles behind it.
  const [filters, setFilters] = useState(NO_RATING_FILTERS);
  const options = useMemo(() => ratingFilterOptions(titles), [titles]);
  const rated = useMemo(() => filterRatingTitles(titles, filters).filter(anime => anime.score != null), [titles, filters]);
  const { gems } = useMemo(() => hiddenGems(titles, { snap: score => snapScore(score, format), minCount: 1 }), [titles, format]);
  const scores = rated.map((anime) => anime.score!).sort((a, b) => a - b);
  const median = scores.length ? scores.length % 2 ? scores[Math.floor(scores.length / 2)] : (scores[scores.length / 2 - 1] + scores[scores.length / 2]) / 2 : null;
  const bands = ratingBands(rated);
  const topRated = [...rated].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const lowRated = [...rated].sort((a, b) => (a.score ?? 0) - (b.score ?? 0));
  const posterItems = (items: Anime[]): ProfilePoster[] => items.map((anime) => ({ id: anime.id, title: anime.title, cover: anime.cover, score: anime.score }));
  // A bar holds every rating that snaps to it in the member's rating system (8.75 sits in 8.8 on 10 Point Decimal).
  const selectedTitles = rating == null ? [] : rated.filter((anime) => Math.round((snapScore(anime.score, format) ?? -1) * 100) === Math.round(rating * 100));

  // --- What You Watch: AniList's genre, tag, studio and staff breakdowns.
  const maxGenre = Math.max(1, ...stats.genres.map((genre) => genre.count));
  const decades = useMemo(() => {
    const counts = new Map<string, number>();
    stats.releaseYears.forEach((row) => { const decade = `${Math.floor(row.year / 10) * 10}s`; counts.set(decade, (counts.get(decade) ?? 0) + row.count); });
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.name.localeCompare(a.name));
  }, [stats.releaseYears]);

  // --- How You Watch: AniList's daily activity, and progress from the list.
  const weeks = useMemo(() => calendarWeeks(stats.activity.map((day) => ({ key: day.key, points: day.points })), new Date(), ACTIVITY_WEEKS), [stats.activity]);
  const days = weeks.flat().filter((day) => !day.future);
  const { active: activeDayCount, current: currentStreak, best: bestStreak } = activityStreaks(days);
  const heatColumns = useMemo<HeatCell[][]>(() => weeks.map((week) => week.map((day) => ({
    key: day.key, amount: day.count, title: day.label, off: day.future,
    color: day.count ? withAlpha(c.accent, HEAT_LEVEL_ALPHA[heatLevel(day.count)]) : withAlpha(c.border, 0.3),
  }))), [weeks, c.accent, c.border]);
  const known = titles.reduce((total, anime) => total + Math.max(0, anime.episodes), 0);
  const tracked = titles.reduce((total, anime) => total + (anime.episodes > 0 ? Math.min(anime.episodes, anime.watched) : 0), 0);
  const mostProgress = [...titles].filter((anime) => anime.watched > 0).sort((a, b) => b.watched - a.watched);

  const breakdown = (title: string, rows: StatRow[], total: number, unit?: (row: StatRow) => string) => <View style={{ gap: 10 }}>
    <Section singleLine title={t(title)} />
    {rows.slice(0, 8).map((row) => <View key={row.name} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text numberOfLines={1} style={[s.body, { flex: 1 }]}>{row.name}</Text>
        <Text style={s.small}>{row.count.toLocaleString()}{row.meanScore != null ? ` · ${t("Avg.")} ${row.meanScore.toFixed(1)}` : ""}{unit ? ` · ${unit(row)}` : ""}</Text>
      </View>
      <Progress value={total ? row.count / total : 0} />
    </View>)}
  </View>;

  return <>
    <StatsChapter kicker={t("Overview")} title={t(`${own ? "Your" : "{name}'s"} ${kind === "anime" ? "Anime" : "Manga"} So Far`).replace("{name}", () => subject)} />
    <StatGrid items={overview} />
    {statusRows.length > 0 && <>
      <View accessible accessibilityLabel={statusRows.map((row) => `${t(row.label)}: ${row.count}`).join(", ")} style={{ height: 12, flexDirection: "row", borderRadius: 6, overflow: "hidden", backgroundColor: c.border }}>
        {statusRows.map((row) => <View key={row.key} style={{ flex: row.count, backgroundColor: row.color }} />)}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>{statusRows.map((row) => <View key={row.key} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><View style={{ width: 8, height: 8, borderRadius: 3, backgroundColor: row.color }} /><Text style={s.small}>{t(row.label)} {row.count.toLocaleString()}</Text></View>)}</View>
    </>}

    <StatsChapter number={1} kicker={t("Ratings")} title={t(own ? "How You Rate" : "How They Rate")} caption={t("How the scores spread out. Tap a bar to see the titles behind it.")} />
    {libraryLoading ? <SkeletonBlock style={{ width: "100%", height: 160, borderRadius: 12 }} />
      : <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {activeRatingFilterCount(filters) > 0 && <Pressable accessibilityRole="button" style={{ justifyContent: "center", paddingHorizontal: 8 }}
            onPress={() => { setFilters(NO_RATING_FILTERS); setRating(null); }}><Text style={s.link}>{t("Reset")}</Text></Pressable>}
          {RATING_FILTER_KEYS.map(field => {
            const label = t(field[0].toUpperCase() + field.slice(1));
            return <FilterMenu key={field} label={label} values={["Any", ...options[field]]} value={filters[field]}
              display={value => value === "Any" ? label : field === "country" ? COUNTRY_NAMES[value] ?? value : field === "status" ? t(kind === "manga" && value === "watching" ? "Reading" : value.replace("_", " ").replace(/^./, c => c.toUpperCase())) : value}
              onChange={value => { setFilters({ ...filters, [field]: value }); setRating(null); }} />;
          })}
        </ScrollView>
        {!rated.length ? <Text style={s.small}>{t("No ratings yet")}</Text>
        : <>
          <ProfileRatingDistribution library={rated} onSelect={(score) => setRating(rating === score ? null : score)} selected={rating} active={active} />
          {rating != null && <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Section singleLine title={t("Rated {n}").replace("{n}", displayScore(rating, format))} /><Pressable accessibilityRole="button" accessibilityLabel="Clear rating selection" onPress={() => setRating(null)} style={({ pressed }) => ({ minWidth: 48, minHeight: 48, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}><Text style={s.link}>{t("Clear")}</Text></Pressable></View>
            <ProfilePosterRow key={rating} items={posterItems(selectedTitles.slice(0, MAX_RATING_POSTERS))} showScore pageSwipeGesture={pageSwipeGesture} />
            {selectedTitles.length > MAX_RATING_POSTERS && <Text style={s.small}>{t("+{n} more").replace("{n}", (selectedTitles.length - MAX_RATING_POSTERS).toLocaleString())}</Text>}
          </View>}
          <StatGrid items={[
            { value: rated.length.toLocaleString(), label: t("Titles rated") },
            { value: median?.toFixed(1) ?? "—", label: t("Median rating") },
            { value: bands.atLeast8.toLocaleString(), label: t("Rated 8 or higher") },
            { value: bands.atMost5.toLocaleString(), label: t("Rated 5 or lower") },
          ]} />
          <ShowMore open={more.rate} onToggle={() => toggleMore("rate")} label="ratings" />
          {more.rate && <>
            <Section singleLine title={t("Highest Rated")} /><ProfilePosterRow items={posterItems(topRated.slice(0, 10))} showScore showRank pageSwipeGesture={pageSwipeGesture} />
            <Section singleLine title={t("Lowest Rated")} /><ProfilePosterRow items={posterItems(lowRated.slice(0, 10))} showScore pageSwipeGesture={pageSwipeGesture} />
          </>}
        </>}

      </>}
    {gems.length > 0 && <>
      <Section singleLine title={t(own ? "Your Hidden Gems" : "Their Hidden Gems")} />
      <Text style={s.small}>{t("Highly rated picks from the full list with 50,000 or fewer AniList members.")}</Text>
      <ProfilePosterRow items={posterItems(gems.map(gem => gem.anime))} showScore showRank pageSwipeGesture={pageSwipeGesture} />
    </>}

    <StatsChapter number={2} kicker={t("Taste")} title={t(`What ${own ? "You" : "They"} ${kind === "anime" ? "Watch" : "Read"}`)} caption={t("The genres, tags and people that keep coming back, from AniList.")} />
    {stats.genres.length > 0 && <View accessible accessibilityLabel={stats.genres.slice(0, 8).map((genre) => `${genre.name}: ${genre.count}`).join(", ")} style={{ gap: 7 }}>
      <Section singleLine title={t("Genre Mix")} />
      {stats.genres.slice(0, 8).map((genre, row) => <View key={genre.name} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text numberOfLines={1} style={{ width: 96, color: c.text, fontSize: 12, fontWeight: "700" }}>{t(genre.name)}</Text>
        <View style={{ flex: 1, height: 16, justifyContent: "center" }}>
          <View style={{ width: `${Math.max(3, genre.count / maxGenre * 100)}%`, height: 16, borderRadius: 4, backgroundColor: seriesColors[row % seriesColors.length] }} />
        </View>
        <Text style={{ width: 34, textAlign: "right", color: c.muted, fontSize: 12, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{genre.count}</Text>
        <Text style={{ width: 30, textAlign: "right", color: c.muted, fontSize: 11, fontVariant: ["tabular-nums"] }}>{genre.meanScore?.toFixed(1) ?? "—"}</Text>
      </View>)}
      <Text style={[s.small, { fontSize: 11 }]}>{t("Titles in each genre, and their average score.")}</Text>
    </View>}
    {kind === "anime" && stats.studios.length > 0 && breakdown("Studios", stats.studios, stats.count, (row) => t("{n} days").replace("{n}", formatDays(row.amount)))}
    <ShowMore open={more.taste} onToggle={() => toggleMore("taste")} label="taste" />
    {more.taste && <>
      {stats.tags.length > 0 && breakdown("Tags", stats.tags, stats.count)}
      {stats.formats.length > 0 && <SplitBar title={t("Formats")} rows={stats.formats.slice(0, 7)} />}
      {stats.lengths.length > 0 && <SplitBar title={t(kind === "anime" ? "Episode Counts" : "Chapter Counts")} rows={stats.lengths.slice(0, 7)} />}
      {decades.length > 0 && <SplitBar title={t("Release Decades")} rows={decades.slice(0, 7)} />}
      {stats.countries.length > 1 && <SplitBar title={t("Countries")} rows={stats.countries.slice(0, 7)} />}
      {stats.staff.length > 0 && <PeopleRow title={t(kind === "anime" ? "Staff" : "Authors and Artists")} people={stats.staff} pageSwipeGesture={pageSwipeGesture} />}
      {kind === "anime" && stats.voiceActors.length > 0 && <PeopleRow title={t("Voice Actors")} people={stats.voiceActors} pageSwipeGesture={pageSwipeGesture} />}
    </>}

    <StatsChapter number={3} kicker={t("Habits")} title={t(`How ${own ? "You" : "They"} ${kind === "anime" ? "Watch" : "Read"}`)} caption={t("AniList activity over the last six months, as far back as AniList keeps it.")} />
    <View onLayout={(event) => setGridWidth(Math.floor(event.nativeEvent.layout.width))} style={{ minHeight: 46 }}>
      {gridWidth > 0 && <HeatGrid columns={heatColumns} width={gridWidth} gap={2} active={active} ringColor={c.text}
        describe={(cell) => heatReadout(cell.title ?? cell.key, cell.amount, "update")} onPick={setDayReadout}
        accessibilityLabel={`${activeDayCount} active days in the last six months`} />}
    </View>
    {!!dayReadout && <Text accessibilityLiveRegion="polite" style={s.small}>{dayReadout}</Text>}
    <StatGrid items={[
      { value: activeDayCount, label: t("Active days"), detail: t("Last six months") },
      { value: t("{n} days").replace("{n}", String(currentStreak)), label: t("Current streak") },
      { value: t("{n} days").replace("{n}", String(bestStreak)), label: t("Best streak") },
      { value: libraryLoading ? "—" : known ? `${Math.round(tracked / known * 100)}%` : "—", label: t(`${words.Units} caught up`), detail: libraryLoading || !known ? undefined : `${tracked.toLocaleString()} / ${known.toLocaleString()}` },
    ]} />
    {stats.startYears.length > 0 && <SplitBar title={t("Added by Year")} aside={t("When titles joined the list")} rows={stats.startYears.slice(0, 7).map((row) => ({ name: String(row.year), count: row.count }))} />}
    {mostProgress.length > 0 && <>
      <ShowMore open={more.watch} onToggle={() => toggleMore("watch")} label="habits" />
      {more.watch && <><Section singleLine title={t(`Most ${words.Units} ${kind === "anime" ? "Watched" : "Read"}`)} /><ProfilePosterRow items={posterItems(mostProgress.slice(0, 10))} showScore pageSwipeGesture={pageSwipeGesture} /></>}
    </>}
  </>;
}

/** Faces with how many titles they worked on and the average score: staff, voice actors, authors. */
function PeopleRow({ title, people, pageSwipeGesture }: { title: string; people: PersonStat[]; pageSwipeGesture?: GestureType }) {
  const t = useStrings();
  const { c, s } = useUI();
  const row = <ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
    {people.map((person) => <View key={person.id} accessible accessibilityLabel={`${person.name}, ${person.count} titles${person.meanScore != null ? `, average ${person.meanScore.toFixed(1)}` : ""}`} style={{ width: 78, gap: 5, alignItems: "center" }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, overflow: "hidden", backgroundColor: c.surface }}><CoverImage uri={person.image} width={64} style={{ width: "100%", height: "100%" }} /></View>
      <Text numberOfLines={2} style={[s.small, { fontSize: 11, color: c.text, textAlign: "center", fontWeight: "700" }]}>{person.name}</Text>
      <Text style={[s.small, { fontSize: 10 }]}>{person.count} · {person.meanScore?.toFixed(1) ?? "—"}</Text>
    </View>)}
  </ScrollView>;
  return <View style={{ gap: 10 }}>
    <Section singleLine title={t(title)} />
    {pageSwipeGesture ? <GestureDetector gesture={sidewaysScrollerGesture(pageSwipeGesture)}>{row}</GestureDetector> : row}
  </View>;
}
