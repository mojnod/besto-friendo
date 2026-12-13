import { useStrings } from "../data/languages";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { Animated, Text, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { Anime } from "../data/anime";
import { bucketIndexAtX, formatBucketScore } from "../data/rating-buckets";
import { summarize } from "../data/profile-stats";
import { useUI } from "../design/ui";
import { introWindow, useIntro, useTapPicker } from "./chart-motion";

const CHART_HEIGHT = 58;

/** Where a score sits across the chart, as a percentage, given the score each column stands for. */
function scoreAt(score: number, steps: number[]) {
  const first = steps[0];
  const step = steps.length > 1 ? steps[1] - first : 1;
  return ((score - first) / step + 0.5) / steps.length * 100;
}

/**
 * The profile's rating spread: one column per quarter point, brighter the more titles it holds, the most given score
 * labelled with its count (ties go to the higher score), and a pin under the axis at the average. Empty scores show as a dot on the baseline, so
 * the scale still reads from 1 to 10. The columns rise from the baseline once the overview is in view, and tapping
 * one names its score and count under the axis.
 */
export function ProfileScoreSpread({ library, active = true, ownProfile = false }: { library: Anime[]; active?: boolean; ownProfile?: boolean }) {
  const t = useStrings();
  const { c } = useUI();
  const stats = summarize(library);
  const steps = stats.ratings.map((item) => item.score);
  const max = Math.max(1, ...stats.ratings.map((item) => item.count));
  const peak = stats.rated ? stats.ratings.reduce((best, item) => item.count >= best.count ? item : best) : null;
  const average = stats.average;
  const label = formatBucketScore;
  const [width, setWidth] = useState(0);
  const intro = useIntro(active);
  // The React Compiler keeps this closure stable between renders, so it needs no useCallback of its own.
  const { picked, gesture } = useTapPicker((x) => bucketIndexAtX(x, width, stats.ratings.length));
  const tapped = picked != null ? stats.ratings[picked] : undefined;
  // The tapped column's label sits under the axis, kept inside the card.
  const tappedLeft = tapped && width ? Math.max(0, Math.min(width - 64, scoreAt(tapped.score, steps) / 100 * width - 32)) : 0;
  return <View accessibilityLabel={stats.rated ? `${stats.rated} ratings, most often ${label(peak!.score)}, average ${average!.toFixed(1)}` : t("No ratings yet")}
    style={{ backgroundColor: c.surface, borderRadius: 12, padding: 14 }}>
    <Text accessibilityRole="header" style={{ color: c.muted, fontSize: 11, fontWeight: "700", marginBottom: 8 }}>{t(ownProfile ? "Your Rating Distribution" : "Rating Distribution")}</Text>
    <View>
      <GestureDetector gesture={gesture}>
        <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height: CHART_HEIGHT + 14, flexDirection: "row", alignItems: "flex-end", gap: 1 }}>
          {stats.ratings.map((item, index) => {
            const isPeak = item === peak && !tapped;
            const rise = introWindow(intro, steps.length > 1 ? index / (steps.length - 1) : 0, 0.5);
            return <View key={item.score} style={{ flex: 1, minWidth: 0, alignItems: "center", justifyContent: "flex-end", gap: 2, opacity: picked == null || picked === index ? 1 : 0.45 }}>
              {isPeak && <Animated.Text numberOfLines={1} style={{ position: "absolute", bottom: CHART_HEIGHT + 2, width: 40, textAlign: "center", opacity: rise, color: c.accent, fontSize: 9, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{item.count}</Animated.Text>}
              {item.count
                ? <Animated.View style={{ width: "100%", maxWidth: picked === index ? 16 : 12, height: Math.max(4, item.count / max * CHART_HEIGHT), borderRadius: 4, overflow: "hidden", opacity: 0.35 + 0.65 * item.count / max, transformOrigin: "center bottom", transform: [{ scaleY: rise }] }}>
                  <LinearGradient colors={[c.accent, `${c.accent}55`]} style={{ flex: 1 }} />
                </Animated.View>
                : <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: c.border }} />}
            </View>;
          })}
        </View>
      </GestureDetector>
      <View style={{ height: 1, marginTop: 3, backgroundColor: c.border }} />
      <View style={{ height: 16, marginTop: 3 }}>
        {tapped && <Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ position: "absolute", left: tappedLeft, width: 64, textAlign: "center", color: c.text, fontSize: 10, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{label(tapped.score)} · {tapped.count}</Text>}
        {/* A scale number the average pin would sit on gives way to it, and both give way to a tapped column's label. */}
        {!tapped && [1, 5, 10].filter((score) => average == null || Math.abs(score - average) >= 1.5).map((score) => <Text key={score} style={{ position: "absolute", left: `${scoreAt(score, steps)}%`, width: 20, marginLeft: -10, textAlign: "center", color: c.muted, fontSize: 9 }}>{score}</Text>)}
        {!tapped && average != null && <View style={{ position: "absolute", left: `${scoreAt(average, steps)}%`, width: 56, marginLeft: -28, alignItems: "center" }}>
          <View style={{ width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderBottomWidth: 5, borderLeftColor: "transparent", borderRightColor: "transparent", borderBottomColor: c.text }} />
          <Text numberOfLines={1} style={{ color: c.text, fontSize: 9, fontWeight: "800" }}>{t("avg")} {average.toFixed(1)}</Text>
        </View>}
      </View>
    </View>
  </View>;
}
