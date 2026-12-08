import { memo, useMemo, useState, type ReactNode } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import type { GestureType } from "react-native-gesture-handler";
import type { Anime } from "../data/anime";
import { SERIES_COLORS, withAlpha } from "../data/chart-colors";
import { heatReadout } from "../data/heat-grid";
/** How dark a day is drawn on the activity grid. */
function activityLevel(points: number): 0 | 1 | 2 | 3 {
  return points <= 0 ? 0 : points < 8 ? 1 : points < 20 ? 2 : 3;
}
import { calendarWeeks, dayKey, ratingBands, summarize, type ActivityPoints } from "../data/profile-stats";
import { formatBucketScore } from "../data/rating-buckets";
import { Section, useUI } from "../design/ui";
import { useTheme } from "../design/theme";
import { Pop } from "../design/motion";
import { Progress } from "./app-ui";
import { introWindow, useIntro } from "./chart-motion";
import { HeatGrid, type HeatCell } from "./heat-grid";
import { ProfilePosterRow, type ProfilePoster } from "./profile-poster-row";
import { ShowMore, StatGrid, StatsChapter } from "./recap-sections";

const NO_ACTIVITY: ActivityPoints[] = [];
// Anime Days' shading, so a day looks the same in both grids.
const LEVEL_ALPHA = [0, 0.4, 0.67, 1] as const;

type BreakdownRow = { name: string; count: number };

/**
 * The bars rise from the baseline, left to right, once `active` (the page is in view). With `onSelect`, tapping a bar
 * pops it and dims the rest while `selected` names it.
 */
export function ProfileRatingDistribution({ library, compact = false, monochrome = false, showSummary = true, onSelect, selected = null, active = true }: { library: Anime[]; compact?: boolean; monochrome?: boolean; showSummary?: boolean; onSelect?: (score: number) => void; selected?: number | null; active?: boolean }) {
  const { c, s } = useUI();
  const stats = summarize(library);
  const max = Math.max(1, ...stats.ratings.map((item) => item.count));
  const intro = useIntro(active);
  const selectedBucket = stats.ratings.find((item) => item.score === selected);
  return <View style={{ gap: showSummary ? compact ? 5 : 8 : 0 }}>
    {showSummary && <View accessibilityRole="summary" accessibilityLabel={`${stats.rated} rated anime; average ${stats.average?.toFixed(1) ?? "—"}`} style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={s.small}>{stats.rated} ratings</Text><Text style={s.small}>Avg. {stats.average?.toFixed(1) ?? "—"}</Text>
    </View>}
    {!compact && onSelect && <Text accessibilityLiveRegion="polite" style={s.small}>{selectedBucket ? `${formatBucketScore(selectedBucket.score)} · ${selectedBucket.count} anime` : "Tap a bar to see its rating and anime"}</Text>}
    <View style={{ width: "100%", flexDirection: "row", gap: 1, alignItems: "flex-end", height: compact ? 54 : 160 }}>
      {stats.ratings.map((item, index) => {
        const rise = introWindow(intro, index / (stats.ratings.length - 1), 0.5);
        const isSelected = selected === item.score;
        const column = <View style={{ flex: 1, minWidth: 0, height: "100%", justifyContent: "flex-end", alignItems: "center", gap: compact ? 0 : 4, opacity: selected != null && !isSelected ? 0.4 : 1 }}>
          <Animated.View style={{ width: "100%", maxWidth: compact ? 9 : 12, height: Math.max(2, item.count / max * (compact ? 36 : 106)), borderRadius: compact ? 4 : 5, overflow: "hidden", backgroundColor: monochrome && item.count ? (c.accentFill ?? c.accent) : c.border, justifyContent: "flex-end", transformOrigin: "center bottom", transform: [{ scaleY: rise }] }}>
            {!monochrome && item.statuses.filter((status) => status.count > 0).map((status) => <View key={status.key} style={{ width: "100%", height: `${status.count / item.count * 100}%`, minHeight: status.count ? 1 : 0, backgroundColor: status.color }} />)}
          </Animated.View>
          {!compact && <Text numberOfLines={1} style={{ width: 20, textAlign: "center", color: isSelected ? c.text : c.muted, fontSize: 7, height: 9, fontWeight: isSelected ? "800" : "400" }}>{Number.isInteger(item.score) ? String(item.score) : ""}</Text>}
        </View>;
        return onSelect
          ? <Pressable key={item.score} accessibilityRole="button" accessibilityState={{ selected: isSelected }} accessibilityLabel={`Show anime rated ${formatBucketScore(item.score)}: ${item.count}`} onPress={() => onSelect(item.score)} style={({ pressed }) => ({ flex: 1, minWidth: 0, height: "100%", opacity: pressed ? 0.6 : 1 })}>
            <Pop trigger={isSelected} style={{ flex: 1, minWidth: 0, height: "100%" }}>{column}</Pop>
          </Pressable>
          : <View key={item.score} accessible accessibilityLabel={`${formatBucketScore(item.score)}: ${item.count}`} style={{ flex: 1, minWidth: 0, height: "100%" }}>{column}</View>;
      })}
    </View>
    {compact && <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={[s.small, { fontSize: 9 }]}>1</Text><Text style={[s.small, { fontSize: 9 }]}>5</Text><Text style={[s.small, { fontSize: 9 }]}>10</Text></View>}
    {!compact && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {stats.statuses.map((status) => <View key={status.key} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: status.color }} /><Text style={[s.small, { fontSize: 9 }]}>{status.label}</Text></View>)}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: "#858A94" }} /><Text style={[s.small, { fontSize: 9 }]}>No status</Text></View>
    </View>}
  </View>;
}

function formatWatchTime(minutes: number) {
  const hours = Math.round(minutes / 60);
  if (hours < 1) return `${minutes} min`;
  const wholeDays = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return wholeDays ? `${wholeDays}d ${remainingHours}h` : `${hours.toLocaleString()}h`;
}
