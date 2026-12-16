import { useStrings } from "../data/languages";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { Animated, PixelRatio, Text, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { Anime } from "../data/anime";
import { bucketIndexAtX } from "../data/rating-buckets";
import { useScoreFormat, type ScoreFormat } from "../data/score-format";
import { scoreSpread } from "../data/score-spread";
import { useUI } from "../design/ui";
import { introWindow, useIntro, useTapPicker } from "./chart-motion";

const CHART_HEIGHT = 58;
/** A histogram of 91 or 100 thin bars needs more height to read as a shape. */
const FINE_HEIGHT = 92;
const READOUT_WIDTH = 80;

/**
 * The profile's rating spread, in the viewer's rating system (anilist.co shows everyone's scores in yours): a bar per
 * value the system can give, each rating snapped to it. Smileys, stars and ten points get a labelled column each; the
 * decimal (91 tenths) and 100-point systems are a taller histogram of thin, pixel-aligned bars sharing one gradient,
 * labelled at whole numbers. A coarse bar is brighter the more titles it holds, the most given one is labelled with its count (ties go to the higher
 * score), and a pin under the axis marks the average. Empty columns show as a dot on the baseline, so a coarse scale
 * still reads end to end. The bars rise once the page is in view, and tapping one names it and its count under the
 * axis. Screen readers get one summary of the whole chart rather than up to 100 stops.
 */
export function ProfileScoreSpread({ library, active = true, ownProfile = false, format: formatOverride, title }: {
  library: Anime[]; active?: boolean; ownProfile?: boolean;
  /** Defaults to the signed-in member's rating system. */
  format?: ScoreFormat;
  /** Defaults to "Your Rating Distribution" or "Rating Distribution"; null leaves the heading out. */
  title?: string | null;
}) {
  const t = useStrings();
  const { c } = useUI();
  const viewerFormat = useScoreFormat();
  const spread = scoreSpread(library, formatOverride ?? viewerFormat);
  const { columns, fine, axis, peak, averageAt, averageLabel } = spread;
  const gap = fine ? 0 : columns.length > 5 ? 4 : 10;
  const chartHeight = fine ? FINE_HEIGHT : CHART_HEIGHT;
  const max = Math.max(1, ...columns.map((column) => column.count));
  const [width, setWidth] = useState(0);
  const intro = useIntro(active);
  // The React Compiler keeps this closure stable between renders, so it needs no useCallback of its own.
  const { picked, gesture } = useTapPicker((x) => bucketIndexAtX(x, width, columns.length));
  const tapped = picked != null ? columns[picked] : undefined;
  // The tapped column's readout sits under the axis, kept inside the card.
  const tappedLeft = picked != null && width ? Math.max(0, Math.min(width - READOUT_WIDTH, (picked + 0.5) / columns.length * width - READOUT_WIDTH / 2)) : 0;
  // Every bar with ratings on a coarse scale; on a fine one the few most given, so the summary stays one short read.
  const given = columns.filter((column) => column.count > 0);
  const breakdown = (fine ? [...given].sort((a, b) => b.count - a.count || b.score - a.score).slice(0, 3) : given).map((column) => `${column.spoken}: ${column.count}`).join(", ");
  const heading = title === undefined ? t(ownProfile ? "Your Rating Distribution" : "Rating Distribution") : title;
  return <View accessible accessibilityRole="image"
    accessibilityLabel={spread.rated ? `${spread.rated} ratings, most often ${peak!.spoken}, average ${averageLabel}. ${breakdown}` : t("No ratings yet")}
    style={{ backgroundColor: c.surface, borderRadius: 12, padding: 14 }}>
    {heading != null && <Text style={{ color: c.muted, fontSize: 11, fontWeight: "700", marginBottom: 8 }}>{heading}</Text>}
    <View>
      <GestureDetector gesture={gesture}>
        <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height: chartHeight + 14, flexDirection: "row", alignItems: "flex-end", gap }}>
          {fine ? columns.map((column, index) => {
            // Bars sit on whole pixels with a hairline between them (fractional widths leave uneven seams), and all
            // share one gradient measured from the baseline, so the shape reads as one curve rather than steps.
            const pitch = width / columns.length;
            const left = PixelRatio.roundToNearestPixel(index * pitch);
            const right = PixelRatio.roundToNearestPixel((index + 1) * pitch);
            const barWidth = Math.max(1 / PixelRatio.get(), right - left - (pitch >= 2.5 ? PixelRatio.roundToNearestPixel(Math.min(1, pitch * 0.22)) : 0));
            const isPeak = column === peak && !tapped;
            const rise = introWindow(intro, columns.length > 1 ? index / (columns.length - 1) : 0, 0.5);
            return <View key={column.score} style={{ position: "absolute", left, bottom: 0, width: barWidth, height: chartHeight + 14, justifyContent: "flex-end", alignItems: "center", opacity: picked == null || picked === index ? 1 : 0.4 }}>
              {isPeak && <Animated.Text numberOfLines={1} style={{ position: "absolute", bottom: chartHeight + 2, width: 40, textAlign: "center", opacity: rise, color: c.accent, fontSize: 9, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{column.count}</Animated.Text>}
              {column.count > 0 && <Animated.View style={{ width: "100%", height: Math.max(2, column.count / max * chartHeight), borderTopLeftRadius: 1.5, borderTopRightRadius: 1.5, overflow: "hidden", transformOrigin: "center bottom", transform: [{ scaleY: rise }] }}>
                <LinearGradient colors={[c.accent, `${c.accent}59`]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: chartHeight }} />
              </Animated.View>}
            </View>;
          }) : columns.map((column, index) => {
            const isPeak = column === peak && !tapped;
            const rise = introWindow(intro, columns.length > 1 ? index / (columns.length - 1) : 0, 0.5);
            return <View key={column.score} style={{ flex: 1, minWidth: 0, alignItems: "center", justifyContent: "flex-end", gap: 2, opacity: picked == null || picked === index ? 1 : 0.45 }}>
              {isPeak && <Animated.Text numberOfLines={1} style={{ position: "absolute", bottom: CHART_HEIGHT + 2, width: 40, textAlign: "center", opacity: rise, color: c.accent, fontSize: 9, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{column.count}</Animated.Text>}
              {column.count
                ? <Animated.View style={{ width: "100%", maxWidth: fine ? undefined : picked === index ? 30 : 26, height: Math.max(fine ? 2 : 4, column.count / max * CHART_HEIGHT), borderRadius: fine ? 1 : 4, overflow: "hidden", opacity: 0.35 + 0.65 * column.count / max, transformOrigin: "center bottom", transform: [{ scaleY: rise }] }}>
                  <LinearGradient colors={[c.accent, `${c.accent}55`]} style={{ flex: 1 }} />
                </Animated.View>
                : fine ? null : <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: c.border }} />}
            </View>;
          })}
        </View>
      </GestureDetector>
      <View style={{ height: 1, marginTop: 3, backgroundColor: c.border }} />
      {fine
        ? <View style={{ height: 12, marginTop: 3 }}>
          {axis.map((item) => <Text key={item.label} numberOfLines={1} style={{ position: "absolute", left: `${item.at * 100}%`, width: 24, marginLeft: -12, textAlign: "center", color: c.muted, fontSize: 9, fontVariant: ["tabular-nums"] }}>{item.label}</Text>)}
        </View>
        : <View style={{ flexDirection: "row", gap, marginTop: 3 }}>
          {columns.map((column, index) => <Text key={column.score} numberOfLines={1} style={{ flex: 1, minWidth: 0, textAlign: "center", color: picked === index ? c.text : c.muted, fontSize: 9, fontWeight: picked === index ? "800" : "400", fontVariant: ["tabular-nums"] }}>{column.mark}</Text>)}
        </View>}
      <View style={{ height: 18, marginTop: 2 }}>
        {tapped && <Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ position: "absolute", left: tappedLeft, width: READOUT_WIDTH, textAlign: "center", color: c.text, fontSize: 10, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{tapped.name} · {tapped.count}</Text>}
        {/* The average pin gives way to a tapped column's readout. */}
        {!tapped && averageAt != null && <View style={{ position: "absolute", left: `${averageAt * 100}%`, width: 56, marginLeft: -28, alignItems: "center" }}>
          <View style={{ width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderBottomWidth: 5, borderLeftColor: "transparent", borderRightColor: "transparent", borderBottomColor: c.text }} />
          <Text numberOfLines={1} style={{ color: c.text, fontSize: 9, fontWeight: "800" }}>{t("avg")} {averageLabel}</Text>
        </View>}
      </View>
    </View>
  </View>;
}
