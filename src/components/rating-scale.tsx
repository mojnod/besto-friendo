import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { useUI } from "../design/ui";
import { haptic } from "../design/haptics";

export function RatingScale({
  value,
  onChange,
  min = 1,
  max = 10,
  step = 0.25,
  ticks = 10,
  initialValue = 7,
  label = "Your rating",
  hint,
  showEmptyThumb = false,
  formatValue = (score) => score.toFixed(2),
}: {
  value: number | null;
  onChange: (score: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ticks?: number;
  initialValue?: number;
  label?: string;
  hint?: string;
  showEmptyThumb?: boolean;
  formatValue?: (score: number) => string;
}) {
  const { c, s } = useUI();
  const [width, setWidth] = useState(1);
  const [trackLeft, setTrackLeft] = useState(0);
  const sliderRef = useRef<View | null>(null);
  const clampAndStep = (score: number) => {
    const safeStep = step > 0 ? step : 1;
    const stepped = min + Math.round((score - min) / safeStep) * safeStep;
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
  const adjust = (delta: number) => set(clampAndStep((value ?? initialValue) + delta));
  const markerValues = Array.from({ length: Math.max(2, ticks) }, (_, index) => min + ((max - min) * index) / (Math.max(2, ticks) - 1));
  return <View style={{ gap: 1 }}>
    <View ref={sliderRef} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityHint={hint} accessibilityValue={{ min, max, now: value ?? undefined, text: value == null ? "Not rated" : `${formatValue(value)} out of ${formatValue(max)}` }} accessibilityActions={[{ name: "increment", label: "Increase rating" }, { name: "decrement", label: "Decrease rating" }]} onAccessibilityAction={(event) => adjust(event.nativeEvent.actionName === "increment" ? step : -step)} onLayout={(event) => measureTrack(event.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false} onResponderGrant={(event) => update(event.nativeEvent.pageX)} onResponderMove={(event) => update(event.nativeEvent.pageX)} style={{ height: 48, justifyContent: "center" }}>
      <View style={{ height: 4, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}><View style={{ width: value == null ? 0 : `${fraction(value) * 100}%`, height: 4, borderRadius: 3, backgroundColor: (c.accentFill ?? c.accent) }} /></View>
      {(value != null || showEmptyThumb) && <View pointerEvents="none" style={{ position: "absolute", left: `${fraction(value ?? initialValue) * 100}%`, marginLeft: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: value == null ? c.surface : (c.accentFill ?? c.accent), borderWidth: value == null ? 2 : 3, borderColor: value == null ? c.muted : c.background }} />}
    </View>
    <View style={{ height: 15, position: "relative" }}>{markerValues.map((tick) => <Text key={tick} style={[s.small, { position: "absolute", left: `${fraction(tick) * 100}%`, width: 20, fontSize: 10, lineHeight: 14, textAlign: "center", transform: [{ translateX: -10 }] }]}>{Number.isInteger(tick) ? tick : tick.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}</Text>)}</View>
  </View>;
}
