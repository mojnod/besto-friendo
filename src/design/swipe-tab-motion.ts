/* eslint-disable react-hooks/immutability -- The pager position is held in Reanimated shared values. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Gesture } from "react-native-gesture-handler";
import { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { pagerBlocked } from "./drag-lock";
import { useReducedMotion } from "./motion";
import { useEventCallback } from "./use-event-callback";
import { setChromeBlurPaused } from "./chrome-blur";

function tabTransition(distance: number, reduced: boolean) {
  "worklet";
  return { duration: reduced ? 0 : Math.max(100, Math.min(180, distance * 160)), easing: Easing.out(Easing.cubic) };
}

export function useSwipeTabMotion(index: number, count: number, width: number, onSwipe: (next: number) => void) {
  const reduced = useReducedMotion();
  const position = useSharedValue(index);
  const anchor = useSharedValue(index);
  const target = useSharedValue(index);
  const origin = useSharedValue(index);
  const dragging = useSharedValue(false);
  // React may commit the previous page after the next gesture has already begun.
  // Remember selections we sent to React so their echoes cannot restart a slide.
  const pending = useRef<number[]>([]);
  const rendered = useRef(index);
  const remember = useCallback((next: number) => {
    if (next === rendered.current && !pending.current.length) return;
    // A reversal can return to the displayed tab before React paints the middle one.
    pending.current = [...pending.current.filter(page => page !== next), next];
  }, []);
  const commitSwipe = useEventCallback((next: number) => {
    if (dragging.value || target.value !== next) return;
    remember(next);
    onSwipe(next);
  });
  const tabWidth = width / count;

  const moveTo = useCallback((next: number, animated = true) => {
    remember(next);
    dragging.value = false;
    target.value = next;
    if (!animated) {
      position.value = next;
      anchor.value = next;
      setChromeBlurPaused(false);
      return;
    }
    const transition = tabTransition(Math.abs(next - position.value), reduced);
    setChromeBlurPaused(true);
    anchor.value = withTiming(next, transition);
    position.value = withTiming(next, transition, (finished) => { if (finished) scheduleOnRN(setChromeBlurPaused, false); });
  }, [anchor, dragging, position, reduced, remember, target]);

  useLayoutEffect(() => {
    if (rendered.current === index) return;
    rendered.current = index;
    const acknowledged = pending.current.lastIndexOf(index);
    if (acknowledged >= 0) {
      pending.current.splice(0, acknowledged + 1);
      return;
    }
    // A new controlled value from outside the pager (e.g. a deep link).
    pending.current = [];
    if (target.value !== index) moveTo(index);
  }, [index, moveTo, target]);
  // A pager that leaves mid-slide never reaches its finish callback, which would leave the glass solid.
  useEffect(() => () => setChromeBlurPaused(false), []);

  const swipe = useMemo(() => {
    const settle = (next: number) => {
      "worklet";
      dragging.value = false;
      target.value = next;
      const transition = tabTransition(Math.abs(next - position.value), reduced);
      anchor.value = withTiming(next, transition);
      position.value = withTiming(next, transition, (finished) => { if (finished) { scheduleOnRN(setChromeBlurPaused, false); scheduleOnRN(commitSwipe, next); } });
    };
    return Gesture.Pan().activeOffsetX([-18, 18]).failOffsetY([-10, 10])
      .onTouchesMove((_event, manager) => { if (pagerBlocked()) manager.fail(); })
      .onStart(() => {
        cancelAnimation(position);
        cancelAnimation(anchor);
        origin.value = position.value;
        dragging.value = true;
        scheduleOnRN(setChromeBlurPaused, true);
      })
      .onUpdate((event) => {
        if (!dragging.value) return;
        const last = count - 1;
        const raw = origin.value - event.translationX / Math.max(1, width);
        position.value = raw < 0 ? raw * 0.2 : raw > last ? last + (raw - last) * 0.2 : raw;
      })
      .onEnd((event, success) => {
        if (!success || !dragging.value) return;
        const advance = Math.abs(event.translationX) > width * 0.2 || Math.abs(event.velocityX) > 420;
        const delta = advance ? (event.translationX < 0 ? 1 : -1) : 0;
        // The finger follows the live position, but each flick advances from the
        // last intended tab even if its animation is less than halfway done.
        settle(Math.max(0, Math.min(count - 1, target.value + delta)));
      })
      .onFinalize((_event, success) => { if (!success && dragging.value) settle(target.value); });
  }, [anchor, commitSwipe, count, dragging, origin, position, reduced, target, width]);

  const pageStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -position.value * width }] }));
  const indicatorStyle = useAnimatedStyle(() => {
    const page = Math.max(0, Math.min(count - 1, position.value));
    // Center the stretched underline between the two edges using transforms only.
    // Its layout stays a single tab wide throughout the swipe.
    return { transform: [{ translateX: (anchor.value + page) * tabWidth / 2 }, { scaleX: 1 + Math.abs(anchor.value - page) }] };
  });

  return { swipe, moveTo, tabWidth, pageStyle, indicatorStyle };
}
