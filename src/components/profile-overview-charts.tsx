import { useStrings } from "../data/languages";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Anime } from "../data/anime";
import type { UserMediaStats } from "../data/anilist/user-stats";
import { withAlpha } from "../data/chart-colors";
import { messageOf } from "../data/error-message";
import { ACTIVITY_WEEKS, HEAT_LEVEL_ALPHA, heatLevel, heatReadout } from "../data/heat-grid";
import { paintProfileStats, peekProfileStats, takeProfileRefresh } from "../data/profile-cache";
import { activityStreaks, calendarWeeks } from "../data/profile-stats";
import { useUI } from "../design/ui";
import { HeatGrid, type HeatCell } from "./heat-grid";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { ProfileScoreSpread } from "./profile-score-spread";

type StatsState = { userId: string; stats: UserMediaStats | null; error: string };

/**
 * AniList's daily activity for the member, from the same saved stats the Analytics tab shows (profile-cache.ts): a
 * copy saved in the last 15 minutes is used as it is, an older one is shown at once and refreshed, and pulling to
 * refresh asks again. The activity history is the member's whole account, so the anime stats carry it whatever they
 * watch or read; one request fills both kinds (user-stats.ts), so Analytics opens without asking again.
 */
function useActivityStats(userId: string, active: boolean, refreshKey: number) {
  const [state, setState] = useState<StatsState | null>(() => {
    const saved = peekProfileStats(userId, "anime") ?? peekProfileStats(userId, "manga");
    return saved === undefined ? null : { userId, stats: saved, error: "" };
  });
  const load = useCallback((force = false) => {
    let current = true;
    void paintProfileStats(userId, "anime", (stats) => { if (current) setState({ userId, stats, error: "" }); }, force || takeProfileRefresh(userId, "stats:anime")).catch(
      // A saved copy already on screen stays there; the error only shows when there is nothing to show.
      (cause: unknown) => { if (current) setState((previous) => previous?.userId === userId && !previous.error ? previous : { userId, stats: null, error: messageOf(cause, "These stats could not be loaded.") }); },
    );
    return () => { current = false; };
  }, [userId]);
  useEffect(() => { if (active) return load(); }, [active, load, refreshKey]);
  return { loaded: state?.userId === userId ? state : null, retry: () => { setState(null); load(true); } };
}

/**
 * The Overview's numbers at a glance, as Zenbu's profile had them: how the member rates (in the viewer's rating
 * system) and the last six months of AniList activity with their streak. The ratings come from the list the profile
 * already loaded; the activity from the saved Analytics stats.
 */
export function ProfileOverviewCharts({ userId, library, libraryLoading, libraryError, own, active, refreshKey }: {
  userId: string; library: Anime[]; libraryLoading: boolean; libraryError: string; own: boolean; active: boolean; refreshKey: number;
}) {
  const t = useStrings();
  const { c, s } = useUI();
  const { loaded, retry } = useActivityStats(userId, active, refreshKey);
  const [gridWidth, setGridWidth] = useState(0);
  const [dayReadout, setDayReadout] = useState<string | null>(null);
  const activity = loaded?.stats?.activity;
  const weeks = useMemo(() => calendarWeeks((activity ?? []).map((day) => ({ key: day.key, points: day.points })), new Date(), ACTIVITY_WEEKS), [activity]);
  const streaks = activityStreaks(weeks.flat().filter((day) => !day.future));
  const heatColumns = useMemo<HeatCell[][]>(() => weeks.map((week) => week.map((day) => ({
    key: day.key, amount: day.count, title: day.label, off: day.future,
    color: day.count ? withAlpha(c.accent, HEAT_LEVEL_ALPHA[heatLevel(day.count)]) : withAlpha(c.border, 0.3),
  }))), [weeks, c.accent, c.border]);
  const rated = library.some((anime) => anime.score != null && anime.score > 0);
  const statsLoading = !loaded;
  const showActivity = !loaded || Boolean(loaded.error) || Boolean(loaded.stats);
  const showRatings = rated || (libraryLoading && !libraryError);
  if (!showRatings && !showActivity) return null;

  return <>
    {showRatings && <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t(own ? "Your Rating Distribution" : "Rating Distribution")}</Text>
      {rated ? <ProfileScoreSpread library={library} active={active} ownProfile={own} title={null} />
        : <LoadingGroup label={t("Loading stats")} active={active}><SkeletonBlock style={{ width: "100%", height: 128, borderRadius: 12 }} /></LoadingGroup>}
    </View>}
    {showActivity && <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t("Activity")}</Text>
      {loaded?.error
        ? <Pressable accessibilityRole="button" onPress={retry} style={{ padding: 14, borderRadius: 12, backgroundColor: c.surface, gap: 4 }}>
          <Text accessibilityRole="alert" style={s.small}>{t(loaded.error)}</Text><Text style={s.link}>{t("Try Again")}</Text>
        </Pressable>
        : <View style={{ padding: 14, borderRadius: 12, backgroundColor: c.surface, gap: 10 }}>
          <View onLayout={(event) => setGridWidth(Math.floor(event.nativeEvent.layout.width))} style={{ minHeight: 46 }}>
            {gridWidth > 0 && <HeatGrid columns={heatColumns} width={gridWidth} gap={2} loading={statsLoading} active={active} ringColor={c.text}
              describe={(cell) => heatReadout(cell.title ?? cell.key, cell.amount, "update")} onPick={setDayReadout}
              accessibilityLabel={statsLoading ? t("Loading stats") : `${streaks.active} active days in the last six months, current streak ${streaks.current} days`} />}
          </View>
          {!!dayReadout && <Text accessibilityLiveRegion="polite" style={[s.small, { fontSize: 11 }]}>{dayReadout}</Text>}
          <View style={{ flexDirection: "row", gap: 12 }}>
            <Figure value={statsLoading ? "—" : streaks.active.toLocaleString()} label={t("Active days")} detail={t("Last six months")} />
            <Figure value={statsLoading ? "—" : t("{n} days").replace("{n}", String(streaks.current))} label={t("Current streak")} />
          </View>
        </View>}
    </View>}
  </>;
}

function Figure({ value, label, detail }: { value: string; label: string; detail?: string }) {
  const { c, s } = useUI();
  return <View accessible accessibilityLabel={`${label}: ${value}${detail ? `, ${detail}` : ""}`} style={{ flex: 1, minWidth: 0, gap: 1 }}>
    <Text numberOfLines={1} style={{ color: c.text, fontSize: 18, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{value}</Text>
    <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{label}{detail ? ` · ${detail}` : ""}</Text>
  </View>;
}
