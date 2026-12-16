import { useStrings } from "../data/languages";
import { Animated, PixelRatio, Pressable, Text, View } from "react-native";
import type { Anime } from "../data/anime";
import { useMemo, useState, type ReactNode } from "react";
import { summarize } from "../data/profile-stats";
import { displayScore, snapScore, useScoreFormat } from "../data/score-format";
import { spreadValues } from "../data/score-spread";
import { useUI } from "../design/ui";
import { Pop } from "../design/motion";
import { introWindow, useIntro } from "./chart-motion";

/** A histogram of 91 or 100 thin bars needs more height to read as a shape. */
const FINE_HEIGHT = 136;
const FINE_COMPACT_HEIGHT = 46;
const NO_STATUS = "#858A94";

/**
 * One bar per value of the member's rating system (tenths on 10 Point Decimal, 1-100 on 100 Point...), each rating
 * snapped to it first, stacked by watch status. The bars rise from the baseline, left to right, once `active` (the
 * page is in view). With `onSelect`, tapping a bar pops it and dims the rest while `selected` names it.
 * Fine scales (91 tenths, 100 points) are a histogram of equal, pixel-aligned bars with a hairline between them, each
 * one column split by colour under a rounded top, sitting on a baseline labelled at whole numbers.
 */
export function ProfileRatingDistribution({ library, compact = false, monochrome = false, showSummary = true, onSelect, selected = null, active = true }: { library: Anime[]; compact?: boolean; monochrome?: boolean; showSummary?: boolean; onSelect?: (score: number) => void; selected?: number | null; active?: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  const format = useScoreFormat();
  const stats = useMemo(() => summarize(library, spreadValues(format), (score) => snapScore(score, format)), [library, format]);
  const [width, setWidth] = useState(0);
  const fine = stats.ratings.length > 12;
  const label = (score: number) => displayScore(score, format);
  // Fine scales label whole numbers only (1...10, or 10...100); coarse ones label every bar.
  const axisLabel = (score: number) => !fine || Number.isInteger(Number(score.toFixed(4))) ? label(score) : "";
  const max = Math.max(1, ...stats.ratings.map((item) => item.count));
  const intro = useIntro(active);
  const selectedBucket = stats.ratings.find((item) => item.score === selected);
  const fineHeight = compact ? FINE_COMPACT_HEIGHT : FINE_HEIGHT;
  type Rating = (typeof stats.ratings)[number];

  // The bar's status segments, square and stacked in one clipped column so the bar reads as a single shape split by
  // colour. Ratings whose list status has no colour of its own leave the column's own colour showing on top.
  const segments = (item: Rating) => {
    if (monochrome) return null;
    const shown = item.statuses.filter((status) => status.count > 0);
    const rest = item.count - shown.reduce((sum, status) => sum + status.count, 0);
    return <>
      {rest > 0 && <View style={{ flex: rest }} />}
      {shown.map((status) => <View key={status.key} style={{ flex: status.count, minHeight: 1, backgroundColor: status.color }} />)}
    </>;
  };
  const fill = (item: Rating) => monochrome && item.count ? (c.accentFill ?? c.accent) : c.border;
  const pressable = (item: Rating, isSelected: boolean, column: ReactNode, position: object) => onSelect
    ? <Pressable key={item.score} accessibilityRole="button" accessibilityState={{ selected: isSelected }} accessibilityLabel={`Show anime rated ${label(item.score)}: ${item.count}`} onPress={() => onSelect(item.score)} style={({ pressed }) => ({ ...position, opacity: pressed ? 0.6 : 1 })}>
      <Pop trigger={isSelected} style={{ flex: 1, minWidth: 0, height: "100%" }}>{column}</Pop>
    </Pressable>
    : <View key={item.score} accessible accessibilityLabel={`${label(item.score)}: ${item.count}`} style={position}>{column}</View>;

  // Bars sit on whole pixels with a hairline between them (fractional flex widths leave uneven bars and seams). Each
  // bar's slot runs from its left edge to the next bar's, so a tap anywhere in it picks the bar drawn there.
  const pitch = width / stats.ratings.length;
  const slot = (index: number) => {
    const left = PixelRatio.roundToNearestPixel(index * pitch);
    const right = PixelRatio.roundToNearestPixel((index + 1) * pitch);
    const barWidth = Math.max(1 / PixelRatio.get(), right - left - (pitch >= 2.5 ? PixelRatio.roundToNearestPixel(Math.min(1, pitch * 0.22)) : 0));
    return { left, width: right - left, barWidth };
  };

  return <View style={{ gap: showSummary ? compact ? 5 : 8 : 0 }}>
    {showSummary && <View accessibilityRole="summary" accessibilityLabel={`${stats.rated} rated anime; average ${stats.average?.toFixed(1) ?? "—"}`} style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={s.small}>{stats.rated} {t("Ratings")}</Text><Text style={s.small}>{t("Avg.")} {stats.average?.toFixed(1) ?? "—"}</Text>
    </View>}
    {!compact && onSelect && <Text accessibilityLiveRegion="polite" style={s.small}>{selectedBucket ? `${label(selectedBucket.score)} · ${selectedBucket.count} anime` : "Tap a bar to see its rating and anime"}</Text>}
    {fine ? <View>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ width: "100%", height: fineHeight }}>
        {width > 0 && stats.ratings.map((item, index) => {
          const rise = introWindow(intro, index / (stats.ratings.length - 1), 0.5);
          const isSelected = selected === item.score;
          const { left, width: slotWidth, barWidth } = slot(index);
          const column = <View style={{ width: barWidth, height: "100%", justifyContent: "flex-end", opacity: selected != null && !isSelected ? 0.4 : 1 }}>
            {item.count > 0 && <Animated.View style={{ width: "100%", height: PixelRatio.roundToNearestPixel(Math.max(2, item.count / max * fineHeight)), borderTopLeftRadius: 1.5, borderTopRightRadius: 1.5, overflow: "hidden", backgroundColor: fill(item), transformOrigin: "center bottom", transform: [{ scaleY: rise }] }}>
              {segments(item)}
            </Animated.View>}
          </View>;
          return pressable(item, isSelected, column, { position: "absolute", left, top: 0, bottom: 0, width: slotWidth });
        })}
      </View>
      <View style={{ height: 1, backgroundColor: c.border }} />
      {!compact && <View style={{ height: 12, marginTop: 3 }}>
        {width > 0 && stats.ratings.map((item, index) => {
          const text = axisLabel(item.score);
          if (!text) return null;
          const { left, barWidth } = slot(index);
          const isSelected = selected === item.score;
          return <Text key={item.score} numberOfLines={1} style={{ position: "absolute", left: left + barWidth / 2 - 12, width: 24, textAlign: "center", color: isSelected ? c.text : c.muted, fontSize: 9, fontWeight: isSelected ? "800" : "400", fontVariant: ["tabular-nums"] }}>{text}</Text>;
        })}
      </View>}
    </View>
      : <View style={{ width: "100%", flexDirection: "row", gap: 1, alignItems: "flex-end", height: compact ? 54 : 160 }}>
        {stats.ratings.map((item, index) => {
          const rise = introWindow(intro, index / (stats.ratings.length - 1), 0.5);
          const isSelected = selected === item.score;
          const column = <View style={{ flex: 1, minWidth: 0, height: "100%", justifyContent: "flex-end", alignItems: "center", gap: compact ? 0 : 4, opacity: selected != null && !isSelected ? 0.4 : 1 }}>
            <Animated.View style={{ width: "100%", maxWidth: compact ? 9 : 12, height: Math.max(2, item.count / max * (compact ? 36 : 106)), borderTopLeftRadius: compact ? 3 : 4, borderTopRightRadius: compact ? 3 : 4, overflow: "hidden", backgroundColor: fill(item), justifyContent: "flex-end", transformOrigin: "center bottom", transform: [{ scaleY: rise }] }}>
              {segments(item)}
            </Animated.View>
            {!compact && <Text numberOfLines={1} style={{ width: 20, textAlign: "center", color: isSelected ? c.text : c.muted, fontSize: 7, height: 9, fontWeight: isSelected ? "800" : "400" }}>{axisLabel(item.score)}</Text>}
          </View>;
          return pressable(item, isSelected, column, { flex: 1, minWidth: 0, height: "100%" });
        })}
      </View>}
    {compact && <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={[s.small, { fontSize: 9 }]}>1</Text><Text style={[s.small, { fontSize: 9 }]}>5</Text><Text style={[s.small, { fontSize: 9 }]}>10</Text></View>}
    {!compact && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {stats.statuses.map((status) => <View key={status.key} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: status.color }} /><Text style={[s.small, { fontSize: 9 }]}>{t(status.label)}</Text></View>)}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: NO_STATUS }} /><Text style={[s.small, { fontSize: 9 }]}>{t("No status")}</Text></View>
    </View>}
  </View>;
}
