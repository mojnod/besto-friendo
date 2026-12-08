import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, Platform } from "react-native";
import { Gesture } from "react-native-gesture-handler";
import { useMotionReady, useReducedMotion } from "../design/motion";

/**
 * Motion shared by the profile's charts (day grids, rating spreads). Everything animates opacity and transform only,
 * so it runs on the native thread, and every piece jumps to its final state under Reduce Motion.
 */
const NATIVE = Platform.OS !== "web";

/**
 * A value that sits at 0 until `active`, then eases to 1 once. Pages on the profile are built before they are seen
 * (the tab beside the one in view), so a chart passes whether its tab is the one showing: it plays when the page
 * lands in view, not while it is built off screen, and does not replay on later visits.
 */
export function useIntro(active = true, duration = 320): Animated.Value {
  const reduced = useReducedMotion();
  const ready = useMotionReady();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active || !ready) return;
    if (reduced) { progress.setValue(1); return; }
    const animation = Animated.timing(progress, { toValue: 1, duration, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE, isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [active, ready, reduced, duration, progress]);
  return progress;
}

/**
 * The slice of an intro that belongs to one element. `position` (0 to 1) is how far along the chart it sits, so
 * elements start one after another from the left. `span` is how much of the intro each one takes.
 */
export function introWindow(progress: Animated.Value, position: number, span = 0.45): Animated.AnimatedInterpolation<number> {
  const start = Math.max(0, Math.min(1, position)) * (1 - span);
  return progress.interpolate({ inputRange: [start, start + span], outputRange: [0, 1], extrapolate: "clamp" });
}

/** A value that sweeps 0 to 1.3 again and again while `running`: the loading shimmer's position. */
export function useSweep(running: boolean, duration = 1400): Animated.Value {
  const reduced = useReducedMotion();
  const [sweep] = useState(() => new Animated.Value(0));
  useEffect(() => {
    sweep.setValue(0);
    if (!running || reduced) return;
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1.3, duration, easing: Easing.linear, useNativeDriver: NATIVE, isInteraction: false }));
    loop.start();
    return () => loop.stop();
  }, [running, reduced, duration, sweep]);
  return sweep;
}

/** Opacity of the element at `position` (0 to 1) as the sweep passes over it: brightest as it goes by. */
export function sweepOpacity(sweep: Animated.Value, position: number, low = 0.3, width = 0.24): Animated.AnimatedInterpolation<number> {
  return sweep.interpolate({ inputRange: [position - width, position, position + width], outputRange: [low, 1, low], extrapolate: "clamp" });
}

/**
 * Tap to pick one thing on a chart, tap it again to let go; whatever is picked clears itself after `lingerMs`.
 * `resolve` turns a touch (x, y in the chart's own space) into a number or string key, or null for nothing there.
 * Only a tap: a sideways drag stays with the profile's tab swipe.
 */
export function useTapPicker<T extends number | string>(resolve: (x: number, y: number) => T | null, lingerMs = 3000) {
  const [picked, setPicked] = useState<T | null>(null);
  useEffect(() => {
    if (picked == null) return;
    const timer = setTimeout(() => setPicked(null), lingerMs);
    return () => clearTimeout(timer);
  }, [picked, lingerMs]);
  const gesture = useMemo(() => Gesture.Tap().runOnJS(true).onEnd((event, success) => {
    if (!success) return;
    const next = resolve(event.x, event.y);
    setPicked((current) => next == null || next === current ? null : next);
  }), [resolve]);
  return { picked, gesture };
}
