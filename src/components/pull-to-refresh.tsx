/* eslint-disable react-hooks/immutability -- Reanimated shared values, written from the gesture to move the page. */
import { useCallback, useEffect, useMemo, useReducer, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, { Easing, interpolate, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useScrollChromeActions } from "../design/scroll-chrome";
import { useUI } from "../design/ui";
import { useEventCallback } from "../design/use-event-callback";

/** How far the page has to come down for a release to refresh, and where it rests while the refresh runs. */
export const PULL_TRIGGER = 72;
export const PULL_REST = 56;
const PULL_MAX = 150;
const SETTLE = { duration: 220, easing: Easing.out(Easing.cubic) };

/** The finger's travel, as how far the page comes: one to one at first, then stiffer, never past PULL_MAX. */
export function pullDistance(travel: number) {
  "worklet";
  if (travel <= 0) return 0;
  return PULL_MAX * (1 - Math.exp(-travel / (PULL_MAX * 1.6)));
}

/**
 * Pull to refresh that brings the page down, as Instagram does: at the top of the list, a pull moves the whole page
 * down with the finger and the spinner sits in the space opened above it, never over the content. Let go past
 * PULL_TRIGGER and the page rests PULL_REST down, spinning, until `refreshing` goes false; let go short of it and the
 * page goes back. Android's own refresh drew its spinner on top of the first rows instead.
 *
 * It needs to know where the list is scrolled to. A tab page using the header's scroll tracking (useChromeScroll) gives
 * that already; any other screen passes `scrollOffset`, from usePullOffset() or useChromeScroll's `offsetOut`. With
 * neither, the pull stays off rather than take over a list it cannot see. The pull takes over only when the list is at
 * its top and the finger goes down more than sideways; anything else is left to the list, to horizontal rails and to
 * the tab pager. `indicatorTop` is where the page's content starts under any header and tabs, where the spinner sits.
 */
export function PullToRefresh({ refreshing, onRefresh, indicatorTop = 0, enabled = true, scrollOffset, children }: {
  refreshing: boolean; onRefresh: () => void; indicatorTop?: number; enabled?: boolean; scrollOffset?: SharedValue<number>; children: ReactNode;
}) {
  const { c } = useUI();
  const chromeOffset = useScrollChromeActions()?.offset;
  const offset = scrollOffset ?? chromeOffset;
  const pull = useSharedValue(0);
  const busy = useSharedValue(refreshing);
  const dismissed = useSharedValue(false);
  const pulling = useSharedValue(false);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  // Cached or skipped refreshes can batch true and false into a single render.
  // Reconcile the gesture even when the parent never commits a busy state.
  const [release, released] = useReducer((n: number) => n + 1, 0);
  const refresh = useEventCallback(() => { onRefresh(); released(); });

  useEffect(() => {
    busy.value = refreshing;
    // A refresh started from elsewhere (a tab tap) shows here too; one that ends lets the page back up.
    if (!refreshing) dismissed.value = false;
    if (!refreshing || !dismissed.value) pull.value = withTiming(refreshing ? PULL_REST : 0, SETTLE);
  }, [refreshing, busy, dismissed, pull, release]);

  // Close the gap once when scrolling resumes. Feeding every scroll offset back into the
  // scroller's transform moved it under its own gesture and doubled the first part of the drag.
  useAnimatedReaction(() => busy.value && (offset?.value ?? 0) > 0.5, (scrolled) => {
    if (!scrolled || dismissed.value) return;
    dismissed.value = true;
    pull.value = withTiming(0, { ...SETTLE, duration: 130 });
  }, [busy, dismissed, offset, pull]);

  const gesture = useMemo(() => Gesture.Pan().enabled(enabled && offset != null).manualActivation(true)
    .onTouchesDown((event, manager) => {
      const touch = event.allTouches[0];
      // A scroll back to the top must finish before a fresh pull can take over.
      if (!touch || busy.value || offset == null || offset.value > 0.5) { manager.fail(); return; }
      startX.value = touch.absoluteX;
      startY.value = touch.absoluteY;
    })
    .onTouchesMove((event, manager) => {
      if (pulling.value) return;
      const touch = event.allTouches[0];
      if (!touch) return;
      const dx = touch.absoluteX - startX.value;
      const dy = touch.absoluteY - startY.value;
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dy > 0 && dy > Math.abs(dx) && !busy.value && offset != null && offset.value <= 0.5) {
        pulling.value = true;
        manager.activate();
      }
      else manager.fail();
    })
    .onUpdate((event) => { pull.value = pullDistance(event.absoluteY - startY.value); })
    .onEnd((_event, success) => {
      if (success && pull.value >= PULL_TRIGGER) {
        busy.value = true;
        pull.value = withTiming(PULL_REST, SETTLE);
        scheduleOnRN(refresh);
      } else pull.value = withTiming(0, SETTLE);
    })
    .onFinalize((_event, success) => {
      if (!success && pulling.value && !busy.value) pull.value = withTiming(0, SETTLE);
      pulling.value = false;
    }), [enabled, offset, busy, pulling, pull, refresh, startX, startY]);

  const pageStyle = useAnimatedStyle(() => ({ transform: [{ translateY: pull.value }] }));
  const spinnerStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pull.value, [8, PULL_TRIGGER * 0.8], [0, 1], "clamp"),
    transform: [
      { translateY: Math.max(0, pull.value - 36) / 2 },
      { scale: interpolate(pull.value, [0, PULL_TRIGGER], [0.6, 1], "clamp") },
      { rotate: `${pull.value * 3}deg` },
    ],
  }));

  return <GestureDetector gesture={gesture}>
    <View style={{ flex: 1 }} collapsable={false}>
      <Reanimated.View pointerEvents="none" accessibilityElementsHidden={!refreshing} accessibilityLiveRegion="polite" accessibilityLabel={refreshing ? "Refreshing" : undefined}
        style={[styles.indicator, { top: indicatorTop + 2 }, spinnerStyle]}>
        <View style={[styles.badge, { backgroundColor: c.surface }]}><ActivityIndicator size="small" color={c.accent} /></View>
      </Reanimated.View>
      <Reanimated.View style={[{ flex: 1 }, pageStyle]}>{children}</Reanimated.View>
    </View>
  </GestureDetector>;
}

const styles = StyleSheet.create({
  indicator: { position: "absolute", left: 0, right: 0, height: 36, alignItems: "center", justifyContent: "center", zIndex: 1 },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});

/**
 * A scroll position for PullToRefresh on a screen outside the header's scroll tracking: spread `scrollProps` on the
 * list and pass `offset` as its `scrollOffset`.
 */
export function usePullOffset() {
  const offset = useSharedValue(0);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => { offset.value = event.nativeEvent.contentOffset.y; }, [offset]);
  return { offset, scrollProps: { onScroll, scrollEventThrottle: 16 } };
}
