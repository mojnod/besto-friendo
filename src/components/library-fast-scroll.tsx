/* eslint-disable react-hooks/immutability -- Gesture handlers drive Reanimated shared values. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import Reanimated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrollChromeActions } from "../design/scroll-chrome";
import { useReducedMotion } from "../design/motion";
import { Icon, useUI } from "../design/ui";
import { MAIN_TAB_BAR_HEIGHT } from "./main-tab-bar";

const THUMB_HEIGHT = 48;
const clamp = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

/** Uses native list measurements, so trackers, collapsed sections and grid density all count. */
export function LibraryFastScroll({ count, contentHeight, viewportHeight, onSeek }: { count: number; contentHeight: number; viewportHeight: number; onSeek: (offset: number) => void }) {
  const { c } = useUI();
  const insets = useSafeAreaInsets();
  const chrome = useScrollChromeActions();
  const offset = chrome?.offset;
  const scrolling = chrome?.scrolling;
  const progress = chrome?.navigationProgress;
  const reduced = useReducedMotion();
  const [trackHeight, setTrackHeight] = useState(0);
  const [dragging, setDragging] = useState(false);
  // A dragged thumb follows the finger, not delayed native scroll acknowledgements.
  const dragFraction = useSharedValue(0);
  const dragTravel = useSharedValue(0);
  const scrubActive = useSharedValue(false);
  const measuredRange = useSharedValue(0);
  const anchor = useRef<number | null>(null);
  const maxOffset = Math.max(0, contentHeight - viewportHeight);
  const travel = Math.max(0, trackHeight - THUMB_HEIGHT);
  const available = count >= 80 && viewportHeight > 0 && maxOffset > viewportHeight && travel > MAIN_TAB_BAR_HEIGHT;
  const geometry = useRef({ available, maxOffset, travel });
  useLayoutEffect(() => { geometry.current = { available, maxOffset, travel }; }, [available, maxOffset, travel]);
  // SectionList refines its content estimate as rows mount. Ease those corrections
  // without adding lag to the actual scroll offset, which stays on the UI thread.
  useLayoutEffect(() => {
    measuredRange.value = measuredRange.value === 0 || reduced ? maxOffset : withTiming(maxOffset, { duration: 160 });
  }, [maxOffset, measuredRange, reduced]);
  const thumbStyle = useAnimatedStyle(() => {
    const fraction = scrubActive.value ? dragFraction.value : measuredRange.value > 0 ? (offset?.value ?? 0) / measuredRange.value : 0;
    const currentTravel = scrubActive.value ? dragTravel.value : Math.max(0, travel - MAIN_TAB_BAR_HEIGHT * (1 - (progress?.value ?? 0)));
    return { transform: [{ translateY: Math.max(0, Math.min(1, fraction)) * currentTravel }] };
  }, [offset, progress, travel, dragFraction, dragTravel, scrubActive, measuredRange]);
  const finish = () => {
    anchor.current = null;
    // Rejoin the native list position; only its scroll listener owns that offset.
    scrubActive.value = false;
    setDragging(false);
    if (scrolling) scrolling.value = 0;
  };
  // Filtering, rotating or changing density cancels a drag against the old geometry.
  useEffect(() => {
    if (anchor.current !== null) finish();
  }, [viewportHeight, trackHeight, count]); // eslint-disable-line react-hooks/exhaustive-deps -- Native content estimates can change during a seek; only viewport changes cancel it.
  useEffect(() => () => { if (anchor.current !== null && scrolling) scrolling.value = 0; }, [scrolling]);
  const responder = useMemo(() => {
    const seek = (fraction: number) => {
      const next = clamp(fraction);
      dragFraction.value = next;
      onSeek(next * geometry.current.maxOffset);
      if (next === 0) chrome?.scrollToTop();
    };
    // eslint-disable-next-line react-hooks/refs -- PanResponder stores callbacks; these refs are only read during a gesture.
    return PanResponder.create({
      onStartShouldSetPanResponder: () => geometry.current.available,
      onMoveShouldSetPanResponder: () => geometry.current.available,
      onPanResponderGrant: () => {
        anchor.current = clamp((offset?.value ?? 0) / geometry.current.maxOffset);
        dragFraction.value = anchor.current;
        // Freeze the usable track for this gesture, including a partly shown navbar.
        // Changing its length beneath a held finger would move the thumb by itself.
        dragTravel.value = Math.max(0, geometry.current.travel - MAIN_TAB_BAR_HEIGHT * (1 - (progress?.value ?? 0)));
        scrubActive.value = true;
        setDragging(true);
        if (scrolling) scrolling.value = 1;
      },
      onPanResponderMove: (_, gesture) => { if (anchor.current !== null && dragTravel.value > 0) seek(anchor.current + gesture.dy / dragTravel.value); },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
      onPanResponderTerminationRequest: () => false,
    });
  }, [onSeek, offset, scrolling, progress, chrome, dragFraction, dragTravel, scrubActive]); // eslint-disable-line react-hooks/exhaustive-deps -- Geometry is read from a ref so native content estimates cannot replace a live responder.
  // Back to top occupies 76 + 44dp above the safe area; leave an 8dp gap.
  // Navbar clearance changes the thumb's travel on the UI thread, not this viewport.
  return <View pointerEvents="box-none" onLayout={event => setTrackHeight(event.nativeEvent.layout.height)} style={{ position: "absolute", top: 8, bottom: 128 + insets.bottom, right: 0, width: 44, zIndex: 25 }}>
    {available && <>
      <Reanimated.View {...responder.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel="Library quick scroll" accessibilityHint="Drag up or down to move quickly through your library" accessibilityActions={[{ name: "increment", label: "Scroll down" }, { name: "decrement", label: "Scroll up" }]}
        onAccessibilityAction={event => {
          const action = event.nativeEvent.actionName;
          if (action !== "increment" && action !== "decrement") return;
          const next = clamp((offset?.value ?? 0) / maxOffset + (action === "increment" ? 0.1 : -0.1));
          onSeek(next * maxOffset);
          if (next === 0) chrome?.scrollToTop();
        }} style={[{ width: 44, height: THUMB_HEIGHT, alignItems: "flex-end", justifyContent: "center", paddingRight: 4 }, thumbStyle]}>
        <View pointerEvents="none" style={{ width: 28, height: 44, borderRadius: 14, backgroundColor: dragging ? (c.accentFill ?? c.accent) : c.surface, alignItems: "center", justifyContent: "center", elevation: 2 }}>
          <Icon name="chevron-up" size={13} color={dragging ? c.accentText : c.muted} />
          <Icon name="chevron-down" size={13} color={dragging ? c.accentText : c.muted} />
        </View>
      </Reanimated.View>
    </>}
  </View>;
}
