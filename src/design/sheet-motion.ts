import { useEffect } from "react";
import { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

export const SHEET_ENTER_MS = 180;
export const SHEET_EXIT_MS = 140;

/** The same value drives entry, finger tracking, restoration and exit: no handoff between animation systems. */
export function useSheetMotion(initialOffset: number, initialScrim = 0) {
  const offset = useSharedValue(initialOffset);
  const scrim = useSharedValue(initialScrim);
  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrim.value }));
  useEffect(() => () => { cancelAnimation(offset); cancelAnimation(scrim); }, [offset, scrim]);
  return { offset, scrim, panelStyle, scrimStyle };
}

export function sheetEnter(scrim: SharedValue<number>, offset: SharedValue<number>) {
  scrim.value = withTiming(1, { duration: 150 });
  offset.value = withTiming(0, { duration: SHEET_ENTER_MS, easing: Easing.out(Easing.cubic) });
}

export function sheetExit(scrim: SharedValue<number>, offset: SharedValue<number>, height: number, done: (finished: boolean) => void, duration = SHEET_EXIT_MS) {
  scrim.value = withTiming(0, { duration });
  offset.value = withTiming(Math.max(height, 1), { duration, easing: Easing.out(Easing.cubic) }, (finished) => {
    scheduleOnRN(done, Boolean(finished));
  });
}
