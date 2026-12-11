/* eslint-disable react-hooks/immutability -- Reanimated shared values are reset in focus effects and updated by UI-thread scroll worklets. */
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { View, type NativeScrollEvent } from "react-native";
import Reanimated, { cancelAnimation, Easing, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useFocusEffect } from "expo-router";
import { useReducedMotion } from "./motion";
import { ChromeBackdrop, ChromeBlurTarget, setChromeBlurPaused, useChromeGlass } from "./chrome-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const CHROME_HEADER_HEIGHT = 48;
export const CHROME_TAB_BAR_HEIGHT = 46;
export const CHROME_STACK_HEIGHT = CHROME_HEADER_HEIGHT + CHROME_TAB_BAR_HEIGHT;
export const CHROME_SETTLE_MS = 160;
const SCROLL_TO_TOP_CHECK_MS = 400;
const NAVIGATION_REVEAL_DISTANCE = 64;
const BANNER_SOLID_FROM = 175;
const BANNER_CLEAR_BELOW = 155;

function bottomNavigationProgress(progress: number, distanceFromEnd: number) {
  "worklet";
  return Math.min(progress, distanceFromEnd / NAVIGATION_REVEAL_DISTANCE);
}

type ScrollToTopHandler = (animated: boolean) => void;

type ChromeContextValue = {
  scrolled: boolean;
  hidden: boolean;
  navigationHidden: boolean;
  /** Whether a picture (a profile banner) sits behind the header, so it should draw white icons. */
  overImage: boolean;
  setOverImage: (overImage: boolean) => void;
  progress: SharedValue<number>;
  navigationHeight: number;
  navigationProgress: SharedValue<number>;
  /** 0 over a banner, 1 once scrolled past it: the header background, set on the UI thread. */
  solid: SharedValue<number>;
  offset: SharedValue<number>;
  /** 1 during a drag or coast; settles to 0 after scrolling stops. */
  scrolling: SharedValue<number>;
  scrollingToTop: SharedValue<boolean>;
  setScrolled: (scrolled: boolean) => void;
  setHidden: (hidden: boolean) => void;
  registerScrollToTop: (handler: ScrollToTopHandler) => () => void;
  scrollToTop: () => void;
};
/**
 * What never changes while the header hides and shows: the setters, the shared values and the scroll-to-top handlers.
 * A screen that only drives the chrome reads these, so it is not rendered again each time the header flips. (The
 * profile is one very large component: it was rebuilt, pages and charts and all, on every scroll-direction change.)
 */
type ChromeActions = Pick<ChromeContextValue, "setOverImage" | "progress" | "navigationHeight" | "navigationProgress" | "solid" | "offset" | "scrolling" | "scrollingToTop" | "setScrolled" | "setHidden" | "registerScrollToTop" | "scrollToTop">;
const ChromeContext = createContext<ChromeContextValue | null>(null);
const ChromeActionsContext = createContext<ChromeActions | null>(null);

export function ScrollChromeProvider({ children, navigationHeight }: PropsWithChildren<{ navigationHeight: number }>) {
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [navigationHidden, setNavigationHidden] = useState(false);
  const [overImage, setOverImage] = useState(false);
  const progress = useSharedValue(0);
  const navigationProgress = useSharedValue(0);
  const solid = useSharedValue(0);
  const offset = useSharedValue(0);
  const scrolling = useSharedValue(0);
  const scrollingToTop = useSharedValue(false);
  const hiddenFlag = useSharedValue(false);
  const navigationHiddenFlag = useSharedValue(false);
  const reduced = useReducedMotion();
  const scrollToTopHandler = useRef<ScrollToTopHandler | null>(null);
  const topCheck = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Visibility belongs to the navigator, not to whichever page happens to be focused.
  // Keep hit testing in sync even if a settle finishes during a tab switch.
  useAnimatedReaction(() => [progress.value, navigationProgress.value] as const, ([position, navigationPosition]) => {
    const nextHidden = hiddenFlag.value ? position > 0.92 : position >= 0.999;
    if (nextHidden !== hiddenFlag.value) {
      hiddenFlag.value = nextHidden;
      scheduleOnRN(setHidden, nextHidden);
    }
    const nextNavigationHidden = navigationHiddenFlag.value ? navigationPosition > 0.92 : navigationPosition >= 0.999;
    if (nextNavigationHidden !== navigationHiddenFlag.value) {
      navigationHiddenFlag.value = nextNavigationHidden;
      scheduleOnRN(setNavigationHidden, nextNavigationHidden);
    }
  }, [progress, navigationProgress]);

  // Pause live BlurView re-blurring during active vertical drag/coast so high-refresh-rate lists stay smooth.
  useAnimatedReaction(() => scrolling.value > 0.5, (active, previous) => {
    if (active !== previous) scheduleOnRN(setChromeBlurPaused, active, "scroll");
  }, [scrolling]);

  const cancelTopCheck = useCallback(() => {
    if (topCheck.current != null) clearTimeout(topCheck.current);
    topCheck.current = null;
    scrollingToTop.value = false;
  }, [scrollingToTop]);
  const registerScrollToTop = useCallback((handler: ScrollToTopHandler) => {
    cancelTopCheck();
    scrollToTopHandler.current = handler;
    return () => {
      if (scrollToTopHandler.current === handler) {
        scrollToTopHandler.current = null;
        cancelTopCheck();
      }
    };
  }, [cancelTopCheck]);
  const scrollToTop = useCallback(() => {
    const transition = { duration: reduced ? 0 : CHROME_SETTLE_MS, easing: Easing.out(Easing.cubic) };
    progress.value = withTiming(0, transition);
    navigationProgress.value = withTiming(0, transition);
    const scroll = scrollToTopHandler.current;
    if (!scroll) return;
    cancelTopCheck();
    scrollingToTop.value = true;
    scroll(!reduced);
    // A layout change can leave the native scroll offset above zero after the animation.
    topCheck.current = setTimeout(() => {
      topCheck.current = null;
      if (!scrollingToTop.value || scrollToTopHandler.current !== scroll) return;
      if (offset.value > 0) scroll(false);
      scrollingToTop.value = false;
    }, SCROLL_TO_TOP_CHECK_MS);
  }, [progress, navigationProgress, reduced, cancelTopCheck, scrollingToTop, offset]);

  const value = useMemo(() => ({ scrolled, hidden, navigationHidden, overImage, setOverImage, progress, navigationHeight, navigationProgress, solid, offset, scrolling, scrollingToTop, setScrolled, setHidden, registerScrollToTop, scrollToTop }), [scrolled, hidden, navigationHidden, overImage, progress, navigationHeight, navigationProgress, solid, offset, scrolling, scrollingToTop, registerScrollToTop, scrollToTop]);
  const actions = useMemo(() => ({ setOverImage, progress, navigationHeight, navigationProgress, solid, offset, scrolling, scrollingToTop, setScrolled, setHidden, registerScrollToTop, scrollToTop }), [progress, navigationHeight, navigationProgress, solid, offset, scrolling, scrollingToTop, registerScrollToTop, scrollToTop]);
  return <ChromeActionsContext.Provider value={actions}><ChromeContext.Provider value={value}>{children}</ChromeContext.Provider></ChromeActionsContext.Provider>;
}

/** The chrome's setters and shared values, without its scrolled/hidden state: reading it never re-renders on a scroll. */
export function useScrollChromeActions() {
  return useContext(ChromeActionsContext);
}

export function useScrollChromeState() {
  return useContext(ChromeContext);
}

/** Registers the focused screen's main scroller for header and tab reselect actions. */
export function useRegisterScrollToTop(handler: ScrollToTopHandler) {
  const register = useScrollChromeActions()?.registerScrollToTop;
  const handlerRef = useRef(handler);
  useLayoutEffect(() => { handlerRef.current = handler; }, [handler]);
  useFocusEffect(useCallback(() => {
    if (!register) return;
    const scroll: ScrollToTopHandler = (animated) => handlerRef.current(animated);
    return register(scroll);
  }, [register]));
}

/**
 * How far a page under ChromeFrame runs up behind the status bar: the inset under the glass chrome, 0 elsewhere.
 * The page adds it to its top padding and pull indicator, so it starts where it did.
 */
export function useChromeTopInset() {
  const glass = useChromeGlass();
  const { top } = useSafeAreaInsets();
  return glass ? top : 0;
}

/**
 * Anchor the scroller at the safe area and let the bars draw across it on their way out. Under the glass chrome the
 * page also runs up behind the status bar, under a strip of the same glass, so what scrolls up shows through it
 * blurred instead of stopping at a black bar.
 */
export function ChromeFrame({ topInset, children }: PropsWithChildren<{ topInset: number }>) {
  const glass = useChromeGlass();
  return <View style={{ flex: 1, overflow: "hidden", paddingTop: topInset }}>
      {children}
      {glass && <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: topInset, zIndex: 40, elevation: 40 }}><ChromeBackdrop /></View>}
    </View>;
}

/** The list scrolls in fixed screen coordinates. Only the clip moves, so a row and the bar consume the same drag distance. */
export function ChromePageViewport({ children, height = CHROME_STACK_HEIGHT, overlap = CHROME_STACK_HEIGHT, topInset = 0, banner }: PropsWithChildren<{
  height?: number; overlap?: number; topInset?: number; banner?: { height: number; offset: SharedValue<number> };
}>) {
  const progress = useScrollChromeActions()?.progress;
  const glass = useChromeGlass();
  const behindStatusBar = useChromeTopInset();
  const bannerHeight = banner?.height ?? 0;
  const bannerOffset = banner?.offset;
  const edge = useDerivedValue(() => {
    const chromeBottom = topInset + height * (1 - (progress?.value ?? 0));
    // Let the banner show through at the top. As it scrolls out, restore the clip in the
    // same scroll worklet so later content cannot draw behind the returning header.
    const bannerRemaining = Math.max(0, bannerHeight - (bannerOffset?.value ?? 0));
    return Math.max(0, chromeBottom - bannerRemaining);
  });
  const clip = useAnimatedStyle(() => ({ transform: [{ translateY: edge.value }] }));
  const content = useAnimatedStyle(() => ({ transform: [{ translateY: -edge.value }] }));
  // Under the glass chrome the page runs up behind the bars, which blur it, so there is no clip to move.
  if (glass) return <ChromeBlurTarget style={{ marginTop: -(overlap + behindStatusBar) }}>{children}</ChromeBlurTarget>;
  return <Reanimated.View style={[{ flex: 1, marginTop: -overlap, overflow: "hidden" }, clip]}>
    <Reanimated.View style={[{ flex: 1 }, content]}>{children}</Reanimated.View>
  </Reanimated.View>;
}

/** Spacers inside scroll content must never change height as navigation hides. */
export function ChromeSpacer({ expandedHeight }: { expandedHeight: number }) {
  return <View pointerEvents="none" style={{ height: expandedHeight }} />;
}

/** Full-height page tabs travel the same distance as the header, including across the status-bar inset. */
export function ChromeTabBar({ children, fullHide = false }: PropsWithChildren<{ fullHide?: boolean }>) {
  const chrome = useScrollChromeState();
  const progress = chrome?.progress;
  const style = useAnimatedStyle(() => {
    const position = progress?.value ?? 0;
    return {
      opacity: 1 - position,
      transform: [{ translateY: -position * (fullHide ? CHROME_STACK_HEIGHT : CHROME_HEADER_HEIGHT) }],
    };
  }, [progress, fullHide]);
  const glass = useChromeGlass();
  const { top } = useSafeAreaInsets();
  // One sheet of glass behind the page tabs, reaching up behind the header and the status bar, so header and tabs
  // read as one bar. It travels with the tabs as they hide.
  const backdropStyle = useMemo(() => ({ top: -(CHROME_HEADER_HEIGHT + top) }), [top]);
  const backdrop = glass && fullHide ? <ChromeBackdrop style={backdropStyle} /> : null;
  if (fullHide) return <View pointerEvents={chrome?.hidden ? "none" : "box-none"} accessibilityElementsHidden={chrome?.hidden} importantForAccessibility={chrome?.hidden ? "no-hide-descendants" : "auto"} style={{ height: CHROME_STACK_HEIGHT, paddingTop: CHROME_HEADER_HEIGHT, overflow: "visible", zIndex: 20, elevation: 20 }}>
    <Reanimated.View style={style}>{backdrop}{children}</Reanimated.View>
  </View>;
  return <Reanimated.View style={[{ position: "relative", zIndex: 20, elevation: 20 }, style]}>{children}</Reanimated.View>;
}

/** `offsetOut` also receives the list's scroll position, for a screen outside the tabs (PullToRefresh's scrollOffset). */
export function useChromeScroll(onScrollPosition?: (offset: number, scrollingToTop: boolean) => void, resetKey?: string | number, enabled = true, offsetOut?: SharedValue<number>, headerTravel = CHROME_HEADER_HEIGHT) {
  const chrome = useScrollChromeActions();
  const setScrolled = chrome?.setScrolled;
  const progress = chrome?.progress;
  const navigationProgress = chrome?.navigationProgress;
  const navigationHeight = chrome?.navigationHeight ?? 0;
  const solid = chrome?.solid;
  const pageOffset = chrome?.offset;
  const scrolling = chrome?.scrolling;
  const scrollingToTop = chrome?.scrollingToTop;
  const reduced = useReducedMotion();
  const paneOffsets = useRef<Map<string | number | undefined, number>>(null);
  const lastOffset = useSharedValue(-1);
  const lastContentHeight = useSharedValue(-1);
  const lastReportedOffset = useSharedValue(-1);
  const scrolledFlag = useSharedValue(false);
  const focused = useSharedValue(false);
  const gestureStarted = useSharedValue(false);
  // Whether the member is moving the list: a finger on it, or the coast after a flick.
  const dragging = useSharedValue(false);
  const coasting = useSharedValue(false);
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    const offsets = paneOffsets.current ??= new Map();
    lastOffset.value = -1;
    lastContentHeight.value = -1;
    lastReportedOffset.value = -1;
    scrolledFlag.value = false;
    focused.value = true;
    gestureStarted.value = false;
    dragging.value = false;
    coasting.value = false;
    if (solid) solid.value = 0;
    // Returning from a detail screen can preserve the list's scroll position without another scroll event.
    if (pageOffset) pageOffset.value = offsets.get(resetKey) ?? 0;
    if (scrolling) scrolling.value = 0;
    // Bring the header back for the tab or pane coming into view. Left hidden from the last one, it left a header-sized
    // gap above a page sitting at its top (the space is reserved for the header, which was not there).
    const transition = { duration: reduced ? 0 : CHROME_SETTLE_MS, easing: Easing.out(Easing.cubic) };
    if (progress) progress.value = withTiming(0, transition);
    if (navigationProgress) navigationProgress.value = withTiming(0, transition);
    if (!pageOffset || pageOffset.value <= 1) setScrolled?.(false);
    return () => {
      focused.value = false;
      if (scrollingToTop) scrollingToTop.value = false;
      if (pageOffset) {
        const offset = lastOffset.value;
        if (offset >= 0) offsets.set(resetKey, offset);
      }
      dragging.value = false; coasting.value = false; gestureStarted.value = false; if (scrolling) scrolling.value = 0;
    };
  }, [enabled, solid, pageOffset, scrolling, scrollingToTop, progress, navigationProgress, reduced, lastOffset, lastContentHeight, lastReportedOffset, scrolledFlag, focused, gestureStarted, dragging, coasting, setScrolled, resetKey]));
  const updatePosition = (event: Pick<NativeScrollEvent, "contentOffset" | "contentSize" | "layoutMeasurement">, final = false) => {
    "worklet";
    if (offsetOut) offsetOut.value = Math.max(0, event.contentOffset.y);
    if (!focused.value) return;
    const maxOffset = Math.max(0, event.contentSize.height - event.layoutMeasurement.height);
    const offset = Math.max(0, Math.min(maxOffset, event.contentOffset.y));
    const delta = offset - lastOffset.value;
    const endDistance = maxOffset - offset;
    const returningToTop = scrollingToTop?.value ?? false;
    const moving = !returningToTop && (dragging.value || coasting.value);
    // An anchored list can shift its offset as rows resize. That movement comes from layout.
    const contentResized = lastContentHeight.value >= 0 && Math.abs(event.contentSize.height - lastContentHeight.value) > 0.5;
    const clampedByContent = delta < 0 && lastOffset.value > maxOffset + 0.5;
    const follow = moving && lastOffset.value >= 0 && delta !== 0 && !contentResized && !clampedByContent;
    const atTop = moving && offset === 0;
    if (progress) {
      if (atTop) progress.value = 0;
      else if (follow && headerTravel > 0) progress.value = advanceChrome(progress.value, delta, headerTravel, offset);
    }
    if (navigationProgress && navigationHeight > 0) {
      const previous = navigationProgress.value;
      // Keep the displayed position when the navbar reveals at the end. The next
      // drag then picks up from where the navbar was drawn.
      const next = atTop ? 0 : follow ? advanceChrome(previous, delta, navigationHeight, offset) : previous;
      const bounded = bottomNavigationProgress(next, endDistance);
      if (bounded !== previous) navigationProgress.value = bounded;
    }
    if (pageOffset) pageOffset.value = offset;
    lastOffset.value = offset;
    lastContentHeight.value = event.contentSize.height;
    if (onScrollPosition && lastReportedOffset.value !== offset && (final || offset <= 1 || lastReportedOffset.value < 0 || Math.abs(offset - lastReportedOffset.value) >= 24)) {
      lastReportedOffset.value = offset;
      scheduleOnRN(onScrollPosition, offset, returningToTop);
    }
    const nextScrolled = offset > (scrolledFlag.value ? BANNER_CLEAR_BELOW : BANNER_SOLID_FROM);
    if (nextScrolled !== scrolledFlag.value) {
      scrolledFlag.value = nextScrolled;
      if (solid) solid.value = withTiming(nextScrolled ? 1 : 0, { duration: reduced ? 0 : 120 });
      if (setScrolled) scheduleOnRN(setScrolled, nextScrolled);
    }
  };
  return useAnimatedScrollHandler({
    onBeginDrag(event) {
      if (!focused.value) return;
      // A restored page may not have emitted onScroll yet. Start from the actual
      // drag position so the first upward gesture can reveal navigation immediately.
      if (event) {
        lastOffset.value = Math.max(0, Math.min(Math.max(0, event.contentSize.height - event.layoutMeasurement.height), event.contentOffset.y));
        lastContentHeight.value = event.contentSize.height;
      }
      gestureStarted.value = true;
      if (scrollingToTop) scrollingToTop.value = false;
      dragging.value = true;
      if (scrolling) scrolling.value = 1;
      coasting.value = false;
      if (progress) cancelAnimation(progress);
      if (navigationProgress) cancelAnimation(navigationProgress);
    },
    onEndDrag(event) {
      if (!focused.value || !dragging.value) return;
      // Drag-end carries the native offset even when regular scroll events are coalesced.
      if (event) updatePosition(event, true);
      dragging.value = false;
      if (scrolling) scrolling.value = withDelay(180, withTiming(0, { duration: 0 }));
    },
    onMomentumBegin(event) {
      if (!focused.value || dragging.value || !gestureStarted.value) return;
      coasting.value = true;
      if (scrolling) scrolling.value = 1;
      if (event) updatePosition(event);
    },
    onMomentumEnd(event) {
      // Momentum from an earlier flick can finish after a new drag begins.
      if (!focused.value || dragging.value || !coasting.value) return;
      if (event) updatePosition(event, true);
      coasting.value = false;
      if (scrolling) scrolling.value = withDelay(180, withTiming(0, { duration: 0 }));
      gestureStarted.value = false;
    },
    onScroll(event) {
      updatePosition(event);
    },
  });
}

function advanceChrome(progress: number, delta: number, height: number, offset: number) {
  "worklet";
  return Math.max(0, Math.min(1, offset / height, progress + delta / height));
}
