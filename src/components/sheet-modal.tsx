/* eslint-disable react-hooks/immutability -- Sheet shared values are updated by transitions. */
import { useEffect, useRef, useState, type PropsWithChildren } from "react";
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useReducedMotion } from "../design/motion";
import { useUI } from "../design/ui";
import { useSheetTopDrag } from "../design/sheet-drag";
import { sheetEnter, sheetExit, useSheetMotion } from "../design/sheet-motion";
import Reanimated from "react-native-reanimated";
import { GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";

/** How far down from the sheet's top edge a drag may begin. Below this, touches belong to the sheet's own lists and controls. */
const DRAG_ZONE = 72;

/**
 * Callers pad their panel by the bottom safe-area inset: the window runs under the
 * navigation bar so the panel colour, not black, fills it.
 *
 * A bottom sheet that moves like Quick Log and the anime actions sheet: the backdrop
 * fades while the panel rises from the bottom edge, and both reverse on close. Use it
 * for any panel pinned to the bottom so every sheet enters and leaves the same way.
 *
 * Dragging down from the top of the panel moves it with the finger and, let go far enough or
 * flicked, closes it. Pass `grabber` for a panel that does not draw its own handle.
 */
export function SheetModal({ visible, onClose, closeLabel = "Close", grabber = false, estimatedPanelHeight, children }: PropsWithChildren<{ visible: boolean; onClose: () => void; closeLabel?: string; grabber?: boolean; estimatedPanelHeight?: number }>) {
  const { c } = useUI();
  const reduced = useReducedMotion();
  const { height } = useWindowDimensions();
  const distance = Math.max(Math.min(estimatedPanelHeight ?? height, height), 1);
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const mountedRef = useRef(visible);
  const visibleRef = useRef(false);
  const travel = useRef(distance);
  const { scrim, offset, panelStyle, scrimStyle } = useSheetMotion(distance);
  const drag = useSheetTopDrag({ offset, onDismiss: onClose, zone: DRAG_ZONE });
  useEffect(() => {
    if (visible) {
      // Keyboard/window resizing while a sheet is already open must not replay
      // its entrance animation or hide the fixed search/header controls.
      if (visibleRef.current) return;
      visibleRef.current = true;
      mountedRef.current = true;
      travel.current = distance;
      if (reduced) { scrim.value = 1; offset.value = 0; return; }
      scrim.value = 0;
      offset.value = distance;
      // On this frame, not the next: waiting a frame was a frame of nothing after the tap.
      sheetEnter(scrim, offset);
      return;
    }
    if (!visibleRef.current) return;
    visibleRef.current = false;
    if (!mountedRef.current) return;
    if (reduced) { requestAnimationFrame(() => { mountedRef.current = false; setMounted(false); }); return; }
    sheetExit(scrim, offset, travel.current, (finished) => { if (finished) { mountedRef.current = false; setMounted(false); } });
  }, [visible, reduced, distance, scrim, offset]);
  return <Modal visible={visible || mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <GestureHandlerRootView style={{ flex: 1, justifyContent: "flex-end" }}>
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, scrimStyle, { backgroundColor: "#000000AA" }]} />
      <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={StyleSheet.absoluteFill} />
      <GestureDetector gesture={drag}><Reanimated.View style={panelStyle}>
        {children}
        {grabber && <View pointerEvents="none" style={{ position: "absolute", top: 8, alignSelf: "center", width: 36, height: 4, borderRadius: 2, backgroundColor: c.border }} />}
      </Reanimated.View></GestureDetector>
    </GestureHandlerRootView>
  </Modal>;
}
