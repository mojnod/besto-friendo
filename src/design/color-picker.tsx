import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { foreground } from "./custom-theme";
import { fromHSV, toHSV } from "./color-picker-shape";

/** A native touch picker; gradients describe the color space, not the application's styling. */
export function ColorPicker({ value, disabled, onChange, onGestureStart, onGestureEnd }: { value: string; disabled: boolean; onChange: (color: string) => void; onGestureStart?: () => void; onGestureEnd?: () => void }) {
  const [hsv, setHSV] = useState(() => toHSV(value));
  const emitted = useRef(value.toUpperCase());
  const current = useRef({ hsv, disabled, onChange, onGestureStart, onGestureEnd });
  const areaWidth = useRef(1), hueWidth = useRef(1), areaHeight = useRef(112);
  useEffect(() => {
    if (value.toUpperCase() === emitted.current) return;
    emitted.current = value.toUpperCase();
    const next = toHSV(value);
    // RGB cannot encode a hue for gray, or saturation at black. Retain the
    // chosen coordinates so hue changes still work at the edges of the square.
    setHSV((previous) => ({ ...next, h: next.s === 0 ? previous.h : next.h, s: next.v === 0 ? previous.s : next.s }));
  }, [value]);
  useEffect(() => { current.current = { hsv, disabled, onChange, onGestureStart, onGestureEnd }; }, [hsv, disabled, onChange, onGestureStart, onGestureEnd]);
  const emit = useCallback((next: ReturnType<typeof toHSV>) => {
    const state = current.current;
    if (state.disabled) return;
    const color = fromHSV(next.h, next.s, next.v);
    current.current.hsv = next;
    emitted.current = color;
    setHSV(next);
    state.onChange(color);
  }, []);
  const area = useMemo(() => {
    const update = (x: number, y: number) => emit({ h: current.current.hsv.h, s: Math.max(0, Math.min(1, x / areaWidth.current)), v: 1 - Math.max(0, Math.min(1, y / areaHeight.current)) });
    // eslint-disable-next-line react-hooks/refs -- PanResponder stores these native event callbacks without invoking them during render.
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !current.current.disabled,
      onMoveShouldSetPanResponder: () => !current.current.disabled,
      onPanResponderGrant: (event) => { current.current.onGestureStart?.(); update(event.nativeEvent.locationX, event.nativeEvent.locationY); },
      onPanResponderMove: (event) => update(event.nativeEvent.locationX, event.nativeEvent.locationY),
      onPanResponderRelease: () => current.current.onGestureEnd?.(),
      onPanResponderTerminate: () => current.current.onGestureEnd?.(),
      onPanResponderTerminationRequest: () => false,
    });
  }, [emit]);
  const hue = useMemo(() => {
    const update = (x: number) => emit({ ...current.current.hsv, h: Math.max(0, Math.min(359.99, x / hueWidth.current * 360)) });
    // eslint-disable-next-line react-hooks/refs -- PanResponder stores these native event callbacks without invoking them during render.
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !current.current.disabled,
      onMoveShouldSetPanResponder: () => !current.current.disabled,
      onPanResponderGrant: (event) => { current.current.onGestureStart?.(); update(event.nativeEvent.locationX); },
      onPanResponderMove: (event) => update(event.nativeEvent.locationX),
      onPanResponderRelease: () => current.current.onGestureEnd?.(),
      onPanResponderTerminate: () => current.current.onGestureEnd?.(),
      onPanResponderTerminationRequest: () => false,
    });
  }, [emit]);
  const adjust = (action: string) => {
    if (disabled) return;
    emit({ h: hsv.h, s: Math.max(0, Math.min(1, hsv.s + (action === "moreSaturation" ? 0.05 : action === "lessSaturation" ? -0.05 : 0))),
      v: Math.max(0, Math.min(1, hsv.v + (action === "increment" ? 0.05 : action === "decrement" ? -0.05 : 0))) });
  };
  return <View style={{ gap: 8, opacity: disabled ? 0.5 : 1 }}>
    <View {...area.panHandlers} onLayout={(event) => { areaWidth.current = Math.max(1, event.nativeEvent.layout.width); areaHeight.current = Math.max(1, event.nativeEvent.layout.height); }} accessible accessibilityRole="adjustable" accessibilityLabel="Color saturation and brightness" accessibilityHint="Drag to choose a color. Use actions to adjust brightness or saturation; HEX input is also available." accessibilityState={{ disabled }} accessibilityValue={{ text: `${Math.round(hsv.s * 100)} percent saturation, ${Math.round(hsv.v * 100)} percent brightness` }} accessibilityActions={[{ name: "increment", label: "Increase brightness" }, { name: "decrement", label: "Decrease brightness" }, { name: "moreSaturation", label: "Increase saturation" }, { name: "lessSaturation", label: "Decrease saturation" }]} onAccessibilityAction={(event) => adjust(event.nativeEvent.actionName)} style={{ height: 112, borderRadius: 8, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={["#FFFFFF", fromHSV(hsv.h, 1, 1)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} />
      <LinearGradient pointerEvents="none" colors={["#00000000", "#000000"]} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} />
      <View pointerEvents="none" style={{ position: "absolute", left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: foreground(value), transform: [{ translateX: -9 }, { translateY: -9 }] }} />
    </View>
    <View {...hue.panHandlers} onLayout={(event) => { hueWidth.current = Math.max(1, event.nativeEvent.layout.width); }} accessible accessibilityRole="adjustable" accessibilityLabel="Color hue" accessibilityState={{ disabled }} accessibilityValue={{ min: 0, max: 359, now: Math.min(359, Math.round(hsv.h)) }} accessibilityActions={[{ name: "increment" }, { name: "decrement" }]} onAccessibilityAction={(event) => { if (!disabled) emit({ ...hsv, h: (hsv.h + (event.nativeEvent.actionName === "increment" ? 10 : 350)) % 360 }); }} style={{ height: 36, justifyContent: "center" }}>
      <LinearGradient pointerEvents="none" colors={["#FF0000", "#FFFF00", "#00FF00", "#00FFFF", "#0000FF", "#FF00FF", "#FF0000"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 16, borderRadius: 8 }} />
      <View pointerEvents="none" style={{ position: "absolute", left: `${hsv.h / 360 * 100}%`, width: 12, height: 28, borderRadius: 6, borderWidth: 2, borderColor: "#FFFFFF", backgroundColor: fromHSV(hsv.h, 1, 1), transform: [{ translateX: -6 }] }} />
    </View>
  </View>;
}
