import { useEffect, useState } from "react";
import { StyleSheet, View, type DimensionValue } from "react-native";
import { Image } from "expo-image";
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";
import { useReducedMotion } from "./motion";

type Glow = { left: DimensionValue; top: DimensionValue; size: DimensionValue; dx: number; dy: number; weight: number };
// Three large glows sized against the card's width: one off each top corner and a fainter one low down.
// They overlap, so the colours pool and blend into each other instead of running in straight bands.
const GLOWS: Glow[] = [
  { left: "-48%", top: "-85%", size: "140%", dx: 0.07, dy: 0.05, weight: 1 },
  { left: "22%", top: "-70%", size: "132%", dx: -0.06, dy: 0.06, weight: 0.9 },
  { left: "-12%", top: "40%", size: "125%", dx: 0.05, dy: -0.05, weight: 0.5 },
];

/**
 * Soft pools of colour behind a card's content, from a tinted round glow (assets/glow.png). Colours are
 * used in turn, so two colours give accent, partner, accent. Animated, the glows drift slowly; with
 * reduced motion, or animated off for share captures and small cards, they stay put.
 */
export function Aurora({ colors, strength = 0.3, animated = false }: { colors: string[]; strength?: number; animated?: boolean }) {
  const reducedMotion = useReducedMotion();
  const moving = animated && !reducedMotion;
  const [width, setWidth] = useState(0);
  const drift = useSharedValue(0.5);
  useEffect(() => {
    cancelAnimation(drift);
    if (!moving) { drift.value = 0.5; return; }
    drift.value = 0;
    drift.value = withRepeat(withTiming(1, { duration: 14000, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(drift);
  }, [drift, moving]);
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}
    onLayout={moving ? (event) => setWidth((current) => current === event.nativeEvent.layout.width ? current : event.nativeEvent.layout.width) : undefined}>
    {colors.length > 0 && GLOWS.map((glow, index) => <AuroraGlow key={index} glow={glow} color={colors[index % colors.length]} opacity={strength * glow.weight} drift={drift} width={width} />)}
  </View>;
}

function AuroraGlow({ glow, color, opacity, drift, width }: { glow: Glow; color: string; opacity: number; drift: SharedValue<number>; width: number }) {
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: (drift.value - 0.5) * 2 * glow.dx * width }, { translateY: (drift.value - 0.5) * 2 * glow.dy * width }],
  }));
  return <Reanimated.View style={[{ position: "absolute", left: glow.left, top: glow.top, width: glow.size, aspectRatio: 1, opacity }, motion]}>
    <Image source={require("../../assets/glow.png")} tintColor={color} contentFit="fill" style={{ width: "100%", height: "100%" }} />
  </Reanimated.View>;
}
