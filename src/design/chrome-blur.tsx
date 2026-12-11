import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PropsWithChildren, type RefObject } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { BlurTargetView, BlurView } from "expo-blur";
import { useFocusEffect } from "expo-router";
import { withAlpha } from "../data/chart-colors";
import { useUI } from "./ui";

/**
 * Frosted glass for the header, the page tabs and the navbar, so the page shows through them blurred as it scrolls.
 *
 * Android can only blur a view it has been pointed at (a BlurTargetView), and the blur itself must sit outside that
 * view or it would be drawing itself. So each tab wraps its scrolling content in `ChromeBlurTarget`, which claims the
 * glass while its tab is focused, and every `ChromeBackdrop` (all of them outside the content) blurs whichever page
 * holds it. Before a page has claimed it, the backdrop is a near-solid fill, never a hole onto the page.
 */
type Registry = { target: RefObject<View | null> | null; claim: (ref: RefObject<View | null>) => void; release: (ref: RefObject<View | null>) => void };
const BlurRegistry = createContext<Registry | null>(null);

// The same target, readable from outside the tabs (the notice floats over every screen from the root layout).
let sharedTarget: RefObject<View | null> | null = null;
const listeners = new Set<() => void>();
const subscribeTarget = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

// Paused while pages slide sideways or scroll vertically: the blur redraws its whole target every frame, and with a
// pager inside that is every page in the row. Pausing during active motion keeps 120Hz scrolling smooth while the bars
// hold a near-solid fill.
const pauseReasons = new Set<string>();
const pauseListeners = new Set<() => void>();
const subscribePaused = (listener: () => void) => { pauseListeners.add(listener); return () => { pauseListeners.delete(listener); }; };
export function setChromeBlurPaused(next: boolean, reason = "swipe") {
  const had = pauseReasons.size > 0;
  if (next) pauseReasons.add(reason);
  else pauseReasons.delete(reason);
  const has = pauseReasons.size > 0;
  if (had === has) return;
  pauseListeners.forEach((listener) => listener());
}
const useBlurPaused = () => useSyncExternalStore(subscribePaused, () => pauseReasons.size > 0);

export function ChromeBlurProvider({ children }: PropsWithChildren) {
  const [target, setTarget] = useState<RefObject<View | null> | null>(null);
  useEffect(() => { sharedTarget = target; listeners.forEach((listener) => listener()); }, [target]);
  const claim = useCallback((ref: RefObject<View | null>) => {
    setTarget((current) => (current === ref ? current : ref));
  }, []);
  const release = useCallback((ref: RefObject<View | null>) => {
    setTarget((current) => (current === ref ? null : current));
  }, []);
  const value = useMemo(() => ({ target, claim, release }), [target, claim, release]);
  return <BlurRegistry.Provider value={value}>{children}</BlurRegistry.Provider>;
}

/** The content a focused tab scrolls. Blurred by every backdrop while its tab is in front. */
export function ChromeBlurTarget({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const { c } = useUI();
  const registry = useContext(BlurRegistry);
  const ref = useRef<View | null>(null);
  const claim = registry?.claim;
  const release = registry?.release;
  // Hand off the blur target directly from the old tab to the new one on focus instead of clearing to null on blur,
  // which tore down and rebuilt every native BlurView twice per tab switch.
  useFocusEffect(useCallback(() => { claim?.(ref); }, [claim]));
  useEffect(() => () => release?.(ref), [release]);
  if (Platform.OS !== "android" || !registry) return <View style={[{ flex: 1 }, style]}>{children}</View>;
  // Opaque in the page colour: the blur reads whatever the target holds, and where a page is transparent it read
  // white, which came out as grey bars over a black page.
  return <BlurTargetView ref={ref} style={[{ flex: 1, backgroundColor: c.background }, style]}>{children}</BlurTargetView>;
}

/**
 * Fills its parent with glass: the blurred page plus a dark wash so labels on it stay readable over bright artwork.
 * `opacity` of the wash is the readability dial; the blur alone would let a white poster wash out white text.
 * Memoised: the bars holding it re-render whenever they hide or come back, and rebuilding the blur each time kept
 * the render thread busy for the whole of a scroll.
 */
export const ChromeBackdrop = memo(function ChromeBackdrop({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useUI();
  const target = useContext(BlurRegistry)?.target ?? null;
  const paused = useBlurPaused();
  const base = c.navigationBackground ?? c.background;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, style]}>
    {/* systemChromeMaterialDark darkens with pure black; "dark" lays a grey (25,25,25) over the blur, which read as a
        grey bar against the black page. */}
    {target && <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" tint="systemChromeMaterialDark" intensity={80} style={paused ? styles.parked : StyleSheet.absoluteFill} />}
    <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(base, target && !paused ? 0.45 : 0.94) }]} />
  </View>;
});

/** Frosted glass for something floating over any screen: blurs the focused tab when there is one, else a see-through fill. */
export function FloatingGlass() {
  const { c } = useUI();
  const target = useSyncExternalStore(subscribeTarget, () => sharedTarget);
  const paused = useBlurPaused();
  const base = c.navigationBackground ?? c.background;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    {Platform.OS === "android" && target && <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" tint="systemChromeMaterialDark" intensity={80} style={paused ? styles.parked : StyleSheet.absoluteFill} />}
    <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(base, target && !paused ? 0.5 : 0.82) }]} />
  </View>;
}

/** Whether this screen sits under the glass chrome (the tabs), so bars should drop their solid fills. */
export function useChromeGlass() {
  return useContext(BlurRegistry) != null;
}

// Parked rather than unmounted: tearing the native blur down and building it again cost as much as it saved.
const styles = StyleSheet.create({ parked: { position: "absolute", width: 0, height: 0, opacity: 0 } });
