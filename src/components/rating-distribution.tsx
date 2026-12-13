import { useStrings } from "../data/languages";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import type { RatingBucket } from "../data/anime-detail";
import { bucketIndexAtX, bucketIndexForScoreIn, bucketSummary, formatBucketScore } from "../data/rating-buckets";
import { useUI } from "../design/ui";

const OUTLIER = "#EF6464";
export const RATING_DISTRIBUTION_PLOT_HEIGHT = 86;
/** How long a bar's count stays up after the finger lifts. */
const LINGER_MS = 2200;

/**
 * A title's ratings in quarter-point steps (or half-point ones, for a Persona's slice of them). The member's own rating is marked on its bar, and
 * dragging a finger across the chart (or tapping a bar) shows how many people gave that score.
 * A sideways drag is the chart's; an up or down drag still scrolls the page.
 */
export function RatingDistribution({ buckets, lowBound, highBound, tensDownweighted, myScore = null }: {
  buckets: RatingBucket[];
  lowBound: number | null;
  highBound: number | null;
  tensDownweighted: boolean;
  /** The signed-in member's rating of this title, if they have one. */
  myScore?: number | null;
}) {
  const t = useStrings();
  const { c, s } = useUI();
  const [width, setWidth] = useState(0);
  const [touched, setTouched] = useState<number | null>(null);
  // Once the finger lifts, the count stays up for a moment and then the scale comes back.
  const [released, setReleased] = useState(false);
  useEffect(() => {
    if (!released || touched == null) return;
    const timer = setTimeout(() => setTouched(null), LINGER_MS);
    return () => clearTimeout(timer);
  }, [released, touched]);

  const highest = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const mine = bucketIndexForScoreIn(myScore, buckets.length);

  const show = useCallback((x: number) => {
    setReleased(false);
    setTouched(bucketIndexAtX(x, width, buckets.length));
  }, [width, buckets.length]);
  const release = useCallback(() => setReleased(true), []);
  const gesture = useMemo(() => {
    const drag = Gesture.Pan().runOnJS(true).activeOffsetX([-6, 6]).failOffsetY([-12, 12])
      .onStart((event) => show(event.x)).onUpdate((event) => show(event.x)).onFinalize(release);
    const tap = Gesture.Tap().runOnJS(true).onEnd((event) => { show(event.x); release(); });
    return Gesture.Race(drag, tap);
  }, [show, release]);

  if (!total) return <Text style={[s.small, { flex: 1, textAlign: "right" }]}>{t("No ratings yet")}</Text>;
  const outlierCount = buckets.filter((bucket) => bucket.count > 0 && ((lowBound != null && bucket.score < lowBound) || (highBound != null && bucket.score > highBound))).length;
  const shown = touched != null ? buckets[touched] : null;

  return <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
    <GestureDetector gesture={gesture}>
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible accessibilityRole="image"
        accessibilityLabel={`Rating distribution in ${buckets.length > 19 ? "quarter" : "half"}-point steps from 1 to 10. ${total.toLocaleString()} ratings.${myScore != null ? ` You rated it ${formatBucketScore(myScore)}.` : ""}${outlierCount ? ` ${outlierCount} outlier score buckets are highlighted.` : ""}${tensDownweighted ? " Perfect tens are dimmed because they are downweighted." : ""}`}
        accessibilityHint="Drag across the chart to see how many people gave each score"
        style={{ flexDirection: "row", alignItems: "flex-end", height: RATING_DISTRIBUTION_PLOT_HEIGHT, gap: 1, borderBottomWidth: 1, borderBottomColor: c.border }}
      >
        {buckets.map((bucket, index) => {
          const outlier = bucket.count > 0 && ((lowBound != null && bucket.score < lowBound) || (highBound != null && bucket.score > highBound));
          const downweighted = tensDownweighted && bucket.score === 10;
          const isMine = index === mine;
          const isTouched = index === touched;
          const color = isMine ? c.text : outlier ? OUTLIER : bucket.count ? c.accent : c.border;
          const opacity = isTouched || isMine ? 1 : touched != null ? 0.35 : !bucket.count ? 0.32 : downweighted ? 0.32 : outlier ? 0.78 : 0.8;
          return <View key={bucket.score} style={{ flex: 1, height: "100%", justifyContent: "flex-end", alignItems: "center" }}>
            {isMine && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.text, marginBottom: 2 }} />}
            <View style={{ width: "100%", height: bucket.count ? Math.max(2, bucket.count / highest * (isMine ? 75 : 82)) : isMine ? 3 : 1, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: color, opacity }} />
          </View>;
        })}
      </View>
    </GestureDetector>
    {/* One line under the chart: the touched bar's count while a finger is on it, otherwise the scale and the member's own rating. */}
    {shown ? <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[s.small, { fontSize: 11, color: c.text, fontWeight: "700", textAlign: "center" }]}>{formatBucketScore(shown.score)}{"  "}<Text style={{ color: c.muted, fontWeight: "500" }}>{bucketSummary(shown.count, total, t)}{touched === mine ? " · " + t("your rating") : ""}</Text></Text>
      : <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={[s.small, { fontSize: 9 }]}>1</Text>
        {myScore != null && mine != null ? <Text numberOfLines={1} style={[s.small, { fontSize: 10, color: c.text, fontWeight: "700" }]}>{t("You rated {n}").replace("{n}", formatBucketScore(myScore))}</Text> : <Text style={[s.small, { fontSize: 9 }]}>5.5</Text>}
        <Text style={[s.small, { fontSize: 9 }]}>10</Text>
      </View>}
  </View>;
}
