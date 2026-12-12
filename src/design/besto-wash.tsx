import { useCallback, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";
import { useReducedMotion } from "./motion";

/** `hex` moved `amount` of the way to white. */
export function lift(hex: string, amount: number) {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) + (255 - ((n >> shift) & 255)) * amount).toString(16).padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

// The sweep: three alpha masks per shape with the grain baked in (the second colour's stretch of the arc, the first's,
// and the bright ridge). "wide" is the Besto Type card's own (scripts/type-wash.py); "tall" and "square" are the same
// light redrawn at 9:16 and 1:1 (scripts/recap-wash.py), so it is never stretched or cropped hard.
const SWEEP = {
  wide: [require("../../assets/wash/band-2.webp"), require("../../assets/wash/band.webp"), require("../../assets/wash/core.webp")],
  tall: [require("../../assets/recap-wash/band-2-story.webp"), require("../../assets/recap-wash/band-story.webp"), require("../../assets/recap-wash/core-story.webp")],
  square: [require("../../assets/recap-wash/band-2-square.webp"), require("../../assets/recap-wash/band-square.webp"), require("../../assets/recap-wash/core-square.webp")],
};
export type WashShape = keyof typeof SWEEP;

const WIDE_OPACITY = [0.5, 0.5, 0.22];
const RECAP_OPACITY = [0.62, 0.66, 0.3];

/** Static cards need the original crop without the animation’s 12% overscan. */
export function StaticWash({ first, second, shape }: { first: string; second: string; shape: WashShape }) {
  const tints = [second, first, lift(first, 0.75)];
  const opacity = shape === "wide" ? WIDE_OPACITY : RECAP_OPACITY;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    {SWEEP[shape].map((source, index) => <Image key={index} source={source} contentFit={shape === "wide" ? "cover" : "fill"}
      contentPosition="right center" tintColor={tints[index]} transition={0} style={[StyleSheet.absoluteFill, { opacity: opacity[index] }]} />)}
  </View>;
}

// How each layer drifts over one cycle, as a share of the wash's width: the two colours move against each other, so
// where they meet shifts, and the ridge moves least. Every layer is drawn a little larger than its box, so the drift
// never shows an edge.
const SWEEP_DRIFT = [{ dx: -0.05, dy: 0.03, scale: 0.03 }, { dx: 0.05, dy: -0.025, scale: 0.02 }, { dx: 0.025, dy: -0.015, scale: 0.015 }];

/**
 * Besto Friendo's grainy light, in the member's Besto Type colours. The Besto Type card's arc; `shape`
 * picks the mask nearest the box.
 * `mirror` flips it, so two washes on one screen do not repeat. It drifts slowly while its screen is in view, and
 * stays still when the phone or the app turns animations off, or with `still` (for anything captured as an image).
 * Fills its parent: give the parent `overflow: "hidden"` and a radius, and put this first so content draws over it.
 */
export function BestoWash({ first, second, shape = "wide", mirror = false, strength = 1, still = false, onReady, onError }: {
  first: string; second?: string; shape?: WashShape; mirror?: boolean; strength?: number; still?: boolean; onReady?: () => void; onError?: () => void;
}) {
  const reduced = useReducedMotion();
  const moving = !still && !reduced;
  const [width, setWidth] = useState(0);
  const displayed = useRef(new Set<number>());
  const drift = useSharedValue(0.5);
  // Only while the screen is focused: a wash on a screen underneath the stack should cost nothing.
  useFocusEffect(useCallback(() => {
    if (!moving) { cancelAnimation(drift); drift.set(0.5); return; }
    drift.set(0);
    drift.set(withRepeat(withTiming(1, { duration: 16000, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(drift);
  }, [drift, moving]));
  const tints = [second ?? lift(first, 0.4), first, lift(first, 0.75)];
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    style={[StyleSheet.absoluteFill, { overflow: "hidden" }, mirror && { transform: [{ scaleX: -1 }] }]}>
    {SWEEP[shape].map((source, index) => <DriftLayer key={index} drift={drift} width={width} motion={SWEEP_DRIFT[index]} style={StyleSheet.absoluteFill}>
        <Image source={source} contentFit={shape === "wide" ? "cover" : "fill"} contentPosition="right center" tintColor={tints[index]} transition={0}
          onDisplay={onReady ? () => { displayed.current.add(index); if (displayed.current.size === SWEEP[shape].length) onReady(); } : undefined}
          onError={onError}
          style={{ width: "100%", height: "100%", opacity: (shape === "wide" ? WIDE_OPACITY : RECAP_OPACITY)[index] * strength }} />
      </DriftLayer>)}
  </View>;
}

function DriftLayer({ drift, width, motion, style, children }: { drift: SharedValue<number>; width: number; motion: { dx: number; dy: number; scale: number }; style: object; children: React.ReactNode }) {
  const animated = useAnimatedStyle(() => {
    const t = (drift.value - 0.5) * 2;
    return { transform: [{ translateX: t * motion.dx * width }, { translateY: t * motion.dy * width }, { scale: 1.12 + t * motion.scale }] };
  });
  return <Reanimated.View style={[style, animated]}>{children}</Reanimated.View>;
}
