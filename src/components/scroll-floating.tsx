import { useEffect, useState, type PropsWithChildren } from "react";
import { Keyboard, Pressable } from "react-native";
import Reanimated, { useAnimatedReaction, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrollChromeActions } from "../design/scroll-chrome";
import { useReducedMotion } from "../design/motion";
import { Icon, useUI } from "../design/ui";
import { MAIN_TAB_BAR_HEIGHT } from "./main-tab-bar";

/** Floating actions clear the moving navbar and leave the content unobstructed during scrolling. */
export function ScrollFloating({ children, bottom = 16, center = false, minOffset = 0, reserveNavigation = true }: PropsWithChildren<{ bottom?: number; center?: boolean; minOffset?: number; reserveNavigation?: boolean }>) {
  const chrome = useScrollChromeActions();
  const progress = chrome?.navigationProgress;
  const offset = chrome?.offset;
  const scrolling = chrome?.scrolling;
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const [visible, setVisible] = useState(minOffset === 0);
  useAnimatedReaction(
    () => !keyboardVisible && (scrolling?.value ?? 0) === 0 && (offset?.value ?? 0) >= minOffset,
    (next, previous) => { if (next !== previous) scheduleOnRN(setVisible, next); },
    [keyboardVisible, scrolling, offset, minOffset],
  );
  // Placed above the navbar and moved down with it by a transform. Animating `bottom` instead re-ran layout on every
  // scroll frame while the navbar hid or showed, which made scrolling stutter on Android.
  const style = useAnimatedStyle(() => {
    const shown = !keyboardVisible && (scrolling?.value ?? 0) === 0 && (offset?.value ?? 0) >= minOffset;
    return {
      opacity: withTiming(shown ? 1 : 0, { duration: reduced ? 0 : shown ? 200 : 120 }),
      transform: [
        { translateY: reserveNavigation ? MAIN_TAB_BAR_HEIGHT * (progress?.value ?? 0) : 0 },
        { translateY: withTiming(shown ? 0 : 8, { duration: reduced ? 0 : 160 }) },
      ],
    };
  }, [keyboardVisible, scrolling, offset, minOffset, progress, reduced, reserveNavigation]);
  return <Reanimated.View pointerEvents={visible ? "box-none" : "none"} accessibilityElementsHidden={!visible} importantForAccessibility={visible ? "auto" : "no-hide-descendants"} style={[{ position: "absolute", bottom: insets.bottom + bottom + (reserveNavigation ? MAIN_TAB_BAR_HEIGHT : 0), right: center ? 0 : 20, left: center ? 0 : undefined, alignItems: "center", zIndex: 30, elevation: 30 }, style]}>{children}</Reanimated.View>;
}

export function BackToTop({ bottom = 16, reserveNavigation = true }: { bottom?: number; reserveNavigation?: boolean }) {
  const chrome = useScrollChromeActions();
  const { c } = useUI();
  return <ScrollFloating bottom={bottom} minOffset={480} reserveNavigation={reserveNavigation}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back to top" onPress={() => chrome?.scrollToTop()} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, elevation: 5, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, opacity: pressed ? 0.7 : 1 })}>
      <Icon name="arrow-up" size={21} />
    </Pressable>
  </ScrollFloating>;
}
