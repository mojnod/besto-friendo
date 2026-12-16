import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { useUI } from "../design/ui";
import { haptic } from "../design/haptics";
import { displayScore, markLabel, scoreScale, snapScore, spokenScore, useScoreFormat } from "../data/score-format";

/**
 * The one rating slider. Its range, step, labelled marks and read-out follow the member's AniList scoring system
 * (score-format.ts): 1-100, 1.0-10.0, 1-10, five stars or three smileys. `value` and `onChange` stay on the app's
 * internal 0-10 scale, already snapped to a value the member's format can hold.
 */
export function RatingScale({
  value,
  onChange,
  label = "Your rating",
  hint,
  showEmptyThumb = false,
}: {
  value: number | null;
  onChange: (score: number) => void;
  label?: string;
  hint?: string;
  showEmptyThumb?: boolean;
}) {
  const { c, s } = useUI();
  const format = useScoreFormat();
  const { min, max, step, marks, initial } = scoreScale(format);
  const [width, setWidth] = useState(1);
  const [trackLeft, setTrackLeft] = useState(0);
  const sliderRef = useRef<View | null>(null);
  const clampAndStep = (score: number) => {
    const stepped = min + Math.round((score - min) / step) * step;
    return Number(Math.max(min, Math.min(max, stepped)).toFixed(4));
  };
  const fraction = (score: number) => Math.max(0, Math.min(1, (score - min) / (max - min)));
  // A tick each time the score moves to a new step under the finger (design/haptics).
  const set = (score: number) => {
    if (score !== value) haptic("tick");
    onChange(score);
  };
  const update = (pageX: number) => set(clampAndStep(min + Math.max(0, Math.min(1, (pageX - trackLeft) / width)) * (max - min)));
  const measureTrack = (nextWidth: number) => {
    setWidth(nextWidth);
    sliderRef.current?.measureInWindow((x) => setTrackLeft(x));
  };
  const smiley = format === "POINT_3";
  // A starting value (7 for a title not rated yet) or a score saved under another system sits where the label and the
  // saved score put it: AniList's own rounding (smileys split at 35 and 60), not the nearest point on the track.
  const shown = value == null ? null : clampAndStep(snapScore(value, format) ?? min);
  const adjust = (delta: number) => set(clampAndStep((shown ?? initial) + delta));
  return <View style={{ gap: 1 }}>
    <View ref={sliderRef} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityHint={hint} accessibilityValue={{ text: value == null ? "Not rated" : spokenScore(value, format) }} accessibilityActions={[{ name: "increment", label: "Increase rating" }, { name: "decrement", label: "Decrease rating" }]} onAccessibilityAction={(event) => adjust(event.nativeEvent.actionName === "increment" ? step : -step)} onLayout={(event) => measureTrack(event.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false} onResponderGrant={(event) => update(event.nativeEvent.pageX)} onResponderMove={(event) => update(event.nativeEvent.pageX)} style={{ height: 48, justifyContent: "center" }}>
      <View style={{ height: 4, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}><View style={{ width: shown == null ? 0 : `${fraction(shown) * 100}%`, height: 4, borderRadius: 3, backgroundColor: (c.accentFill ?? c.accent) }} /></View>
      {/* Coarse scales (stars, smileys) show a dot at every value they can hold. */}
      {step >= 2 && marks.map((mark) => <View key={mark} pointerEvents="none" style={{ position: "absolute", left: `${fraction(mark) * 100}%`, marginLeft: -3, width: 6, height: 6, borderRadius: 3, backgroundColor: shown != null && mark <= shown ? (c.accentFill ?? c.accent) : c.border }} />)}
      {(value != null || showEmptyThumb) && <View pointerEvents="none" style={{ position: "absolute", left: `${fraction(shown ?? initial) * 100}%`, marginLeft: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: value == null ? c.surface : (c.accentFill ?? c.accent), borderWidth: value == null ? 2 : 3, borderColor: value == null ? c.muted : c.background }} />}
    </View>
    <View style={{ height: smiley ? 20 : 15, position: "relative" }}>{marks.map((mark) => <Text key={mark} style={[s.small, { position: "absolute", left: `${fraction(mark) * 100}%`, width: 28, fontSize: smiley ? 15 : 10, lineHeight: smiley ? 20 : 14, textAlign: "center", transform: [{ translateX: -14 }] }]}>{markLabel(mark, format)}</Text>)}</View>
  </View>;
}

/** "8.5", "85", "4★" or a smiley: the slider's current value as a heading shows it. */
export function useRatingLabel() {
  const format = useScoreFormat();
  return (score: number) => displayScore(score, format);
}
