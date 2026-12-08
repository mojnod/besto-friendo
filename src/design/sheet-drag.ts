/* eslint-disable react-hooks/immutability -- Gesture worklets intentionally update shared values. */
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { Gesture } from "react-native-gesture-handler";
import { cancelAnimation, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { isSheetDrag, sheetDragOffset, sheetReleaseAction } from "./sheet-release";
import { useReducedMotion } from "./motion";

/** Continuous recognition and movement stay on the UI thread. Only a dismissal decision crosses to JS. */
export function useSheetDrag({ offset, onDismiss, zone = Number.POSITIVE_INFINITY, enabled = true }: {
  offset: SharedValue<number>;
  onDismiss: () => boolean | void;
  /** The gesture is attached to the moving panel or to a dedicated header/handle. */
  zone?: number;
  enabled?: boolean;
}) {
  const reduced = useReducedMotion();
  const latest = useRef(onDismiss);
  useLayoutEffect(() => { latest.current = onDismiss; }, [onDismiss]);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const initialOffset = useSharedValue(0);
  const ended = useSharedValue(false);
  const dragging = useSharedValue(false);
  const dismiss = useCallback(() => {
    if (latest.current() === false) offset.value = reduced ? 0 : withSpring(0, { damping: 25, stiffness: 260, mass: 0.8 });
  }, [offset, reduced]);

  return useMemo(() => Gesture.Pan().enabled(enabled).manualActivation(true)
    .onTouchesDown((event, manager) => {
      ended.value = false;
      const touch = event.changedTouches[0];
      if (!touch || event.numberOfTouches !== 1 || touch.y < 0 || touch.y > zone) { manager.fail(); return; }
      startX.value = touch.absoluteX;
      startY.value = touch.absoluteY;
    })
    .onTouchesMove((event, manager) => {
      if (dragging.value) return;
      const touch = event.changedTouches[0];
      if (!touch || event.numberOfTouches !== 1) { manager.fail(); return; }
      const dx = touch.absoluteX - startX.value;
      const dy = touch.absoluteY - startY.value;
      if (dy < -6 || Math.abs(dx) > 6 && Math.abs(dx) >= Math.abs(dy)) { manager.fail(); return; }
      if (isSheetDrag(dx, dy)) manager.activate();
    })
    .onStart(() => { dragging.value = true; cancelAnimation(offset); initialOffset.value = offset.value; })
    .onUpdate((event) => { offset.value = sheetDragOffset(initialOffset.value + event.translationY); })
    // eslint-disable-next-line react-hooks/refs -- The UI worklet queues dismiss; it does not read the JS ref while building the gesture.
    .onEnd((event) => {
      ended.value = true;
      // RNGH velocity is px/s; the existing release rule uses px/ms.
      if (sheetReleaseAction(event.translationY, event.velocityY / 1000) === "dismiss") scheduleOnRN(dismiss);
      else offset.value = reduced ? 0 : withSpring(0, { damping: 25, stiffness: 260, mass: 0.8 });
    })
    .onFinalize(() => {
      if (dragging.value && !ended.value) offset.value = reduced ? 0 : withSpring(0, { damping: 25, stiffness: 260, mass: 0.8 });
      dragging.value = false;
    }),
  [enabled, zone, offset, startX, startY, initialOffset, ended, dragging, dismiss, reduced]);
}

/** A downward drag may start only in the panel's top strip; controls below keep their own gestures. */
export function useSheetTopDrag(options: Parameters<typeof useSheetDrag>[0]) {
  return useSheetDrag({ zone: 72, ...options });
}
