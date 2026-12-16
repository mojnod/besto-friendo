import { useStrings } from "../data/languages";
import { Animated, Pressable, Text, View } from "react-native";
import type { Anime } from "../data/anime";
import { useMemo } from "react";
import { summarize } from "../data/profile-stats";
import { displayScore, snapScore, useScoreFormat } from "../data/score-format";
import { spreadValues } from "../data/score-spread";
import { useUI } from "../design/ui";
import { Pop } from "../design/motion";
import { introWindow, useIntro } from "./chart-motion";

/**
 * One bar per value of the member's rating system (tenths on 10 Point Decimal, 1-100 on 100 Point...), each rating
 * snapped to it first, stacked by watch status. The bars rise from the baseline, left to right, once `active` (the
 * page is in view). With `onSelect`, tapping a bar pops it and dims the rest while `selected` names it.
 */
export function ProfileRatingDistribution({ library, compact = false, monochrome = false, showSummary = true, onSelect, selected = null, active = true }: { library: Anime[]; compact?: boolean; monochrome?: boolean; showSummary?: boolean; onSelect?: (score: number) => void; selected?: number | null; active?: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  const format = useScoreFormat();
  const stats = useMemo(() => summarize(library, spreadValues(format), (score) => snapScore(score, format)), [library, format]);
  const fine = stats.ratings.length > 12;
  const label = (score: number) => displayScore(score, format);
  // Fine scales label whole numbers only (1...10, or 10...100); coarse ones label every bar.
  const axisLabel = (score: number) => !fine || Number.isInteger(Number(score.toFixed(4))) ? label(score) : "";
  const max = Math.max(1, ...stats.ratings.map((item) => item.count));
  const intro = useIntro(active);
  const selectedBucket = stats.ratings.find((item) => item.score === selected);
  return <View style={{ gap: showSummary ? compact ? 5 : 8 : 0 }}>
    {showSummary && <View accessibilityRole="summary" accessibilityLabel={`${stats.rated} rated anime; average ${stats.average?.toFixed(1) ?? "—"}`} style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={s.small}>{stats.rated} {t("Ratings")}</Text><Text style={s.small}>{t("Avg.")} {stats.average?.toFixed(1) ?? "—"}</Text>
    </View>}
    {!compact && onSelect && <Text accessibilityLiveRegion="polite" style={s.small}>{selectedBucket ? `${label(selectedBucket.score)} · ${selectedBucket.count} anime` : "Tap a bar to see its rating and anime"}</Text>}
    <View style={{ width: "100%", flexDirection: "row", gap: stats.ratings.length > 40 ? 0 : 1, alignItems: "flex-end", height: compact ? 54 : 160 }}>
      {stats.ratings.map((item, index) => {
        const rise = introWindow(intro, index / (stats.ratings.length - 1), 0.5);
        const isSelected = selected === item.score;
        const column = <View style={{ flex: 1, minWidth: 0, height: "100%", justifyContent: "flex-end", alignItems: "center", gap: compact ? 0 : 4, opacity: selected != null && !isSelected ? 0.4 : 1 }}>
          <Animated.View style={{ width: "100%", maxWidth: compact ? 9 : 12, height: Math.max(2, item.count / max * (compact ? 36 : 106)), borderRadius: compact ? 4 : 5, overflow: "hidden", backgroundColor: monochrome && item.count ? (c.accentFill ?? c.accent) : c.border, justifyContent: "flex-end", transformOrigin: "center bottom", transform: [{ scaleY: rise }] }}>
            {!monochrome && item.statuses.filter((status) => status.count > 0).map((status) => <View key={status.key} style={{ width: "100%", height: `${status.count / item.count * 100}%`, minHeight: status.count ? 1 : 0, backgroundColor: status.color }} />)}
          </Animated.View>
          {!compact && <Text numberOfLines={1} style={{ width: 20, textAlign: "center", color: isSelected ? c.text : c.muted, fontSize: 7, height: 9, fontWeight: isSelected ? "800" : "400" }}>{axisLabel(item.score)}</Text>}
        </View>;
        return onSelect
          ? <Pressable key={item.score} accessibilityRole="button" accessibilityState={{ selected: isSelected }} accessibilityLabel={`Show anime rated ${label(item.score)}: ${item.count}`} onPress={() => onSelect(item.score)} style={({ pressed }) => ({ flex: 1, minWidth: 0, height: "100%", opacity: pressed ? 0.6 : 1 })}>
            <Pop trigger={isSelected} style={{ flex: 1, minWidth: 0, height: "100%" }}>{column}</Pop>
          </Pressable>
          : <View key={item.score} accessible accessibilityLabel={`${label(item.score)}: ${item.count}`} style={{ flex: 1, minWidth: 0, height: "100%" }}>{column}</View>;
      })}
    </View>
    {compact && <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={[s.small, { fontSize: 9 }]}>1</Text><Text style={[s.small, { fontSize: 9 }]}>5</Text><Text style={[s.small, { fontSize: 9 }]}>10</Text></View>}
    {!compact && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {stats.statuses.map((status) => <View key={status.key} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: status.color }} /><Text style={[s.small, { fontSize: 9 }]}>{t(status.label)}</Text></View>)}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: "#858A94" }} /><Text style={[s.small, { fontSize: 9 }]}>{t("No status")}</Text></View>
    </View>}
  </View>;
}
