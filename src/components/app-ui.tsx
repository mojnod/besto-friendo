import { useStrings } from "../data/languages";
import { memo, useEffect, useRef, useState } from "react";
import { SheetModal } from "./sheet-modal";
import { SheetPressable } from "./sheet-pressable";
import { Animated, Modal, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Gesture, GestureDetector, type GestureType } from "react-native-gesture-handler";
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useNotices, useNoticeActions } from "../data/app-data";
import type { Anime } from "../data/anime";
import { Icon, Poster, useUI, type IconName } from "../design/ui";
import { FloatingGlass } from "../design/chrome-blur";
import { motion, useReducedMotion } from "../design/motion";
import { useImageRecovery } from "../design/image-recovery";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dragLockHandlers, pagerBlocked, sidewaysScrollerGesture } from "../design/drag-lock";
import { opensAsPopover } from "../design/menu-style";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { FadeImage, markMediaSeen, useMediaTransition } from "./fade-image";

export const POSTER_GRID_GAP = 8;
/** Page side padding the poster grids sit inside (20 each side). */
const POSTER_GRID_PADDING = 40;

/** The phone the grids are designed on: `phoneColumns` across at this width sets the poster size. */
const POSTER_GRID_REFERENCE_WIDTH = 390;

/**
 * A poster grid that spans the content width exactly, so the first and last posters line
 * up with the cards above them. Phones get `phoneColumns` across; wider screens (tablets,
 * unfolded foldables) fit more columns at about the phone's poster size instead of
 * stretching each poster.
 */
export function usePosterGrid(phoneColumns: number) {
  const { width } = useWindowDimensions();
  const content = width - POSTER_GRID_PADDING;
  const target = (POSTER_GRID_REFERENCE_WIDTH - POSTER_GRID_PADDING - POSTER_GRID_GAP * (phoneColumns - 1)) / phoneColumns;
  const columns = Math.max(phoneColumns, Math.floor((content + POSTER_GRID_GAP) / (target + POSTER_GRID_GAP)));
  return { columns, width: Math.floor((content - POSTER_GRID_GAP * (columns - 1)) / columns) };
}

function SegmentItem({ label, selected, onPress, fill = false }: { label: string; selected: boolean; onPress: () => void; fill?: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const pressStartX = useRef<number | null>(null);
  useEffect(() => {
    if (!selected || reduced) return;
    scale.stopAnimation();
    scale.setValue(0.96);
    Animated.spring(scale, { toValue: 1, damping: 18, stiffness: 300, useNativeDriver: Platform.OS !== "web", isInteraction: false }).start();
    return () => scale.stopAnimation();
  }, [reduced, scale, selected]);
  return <Animated.View style={{ flex: fill ? 1 : undefined, transform: [{ scale }] }}><Pressable accessibilityRole="tab" accessibilityState={{ selected }} onPressIn={(event) => { pressStartX.current = event.nativeEvent.pageX; }} onPress={(event) => {
    const start = pressStartX.current;
    pressStartX.current = null;
    if (event.nativeEvent.pageX === 0 || (start != null && Math.abs(event.nativeEvent.pageX - start) < 12)) onPress();
  }} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: fill ? 8 : 14, justifyContent: "center", alignItems: "center", borderRadius: 22, backgroundColor: selected ? c.accentSoft : "transparent", opacity: pressed ? 0.62 : 1 })}><Text numberOfLines={1} style={[s.small, { color: selected ? c.text : c.muted, fontWeight: selected ? "700" : "500", textAlign: "center" }]}>{t(label)}</Text></Pressable></Animated.View>;
}

export function Segments<T extends string>({ values, value, onChange, swipeable = false }: { values: readonly T[]; value: T; onChange: (value: T) => void; swipeable?: boolean }) {
  const { c } = useUI();
  const index = values.indexOf(value);
  function scheduleSwipe(next: T) {
    // Let the browser finish its pointer-up sequence before committing the gesture.
    if (Platform.OS === "web") setTimeout(() => onChange(next), 0);
    else onChange(next);
  }
  const dragX = useSharedValue(0);
  const swipeGesture = Gesture.Pan()
    .enabled(swipeable)
    .onTouchesMove((_event, manager) => { if (pagerBlocked()) manager.fail(); })
    .activeOffsetX([-16, 16])
    .failOffsetY([-14, 14])
    .onUpdate((event) => { dragX.value = Math.max(-24, Math.min(24, event.translationX * 0.18)); })
    .onEnd((event) => {
      if (event.translationX < -motion.swipeDistance && index < values.length - 1) scheduleOnRN(scheduleSwipe, values[index + 1]);
      if (event.translationX > motion.swipeDistance && index > 0) scheduleOnRN(scheduleSwipe, values[index - 1]);
      dragX.value = withSpring(0, { damping: 22, stiffness: 300 });
    })
    .onFinalize(() => { dragX.value = withSpring(0, { damping: 22, stiffness: 300 }); });
  const swipeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: dragX.value }] }));
  const content = swipeable ? <Reanimated.View style={[{ flexDirection: "row", gap: 2, padding: 3 }, swipeStyle]}>
      {values.map((label) => <SegmentItem key={label} label={label} selected={value === label} onPress={() => onChange(label)} fill />)}
    </Reanimated.View> : <ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4, padding: 3 }}>
      {values.map((label) => <SegmentItem key={label} label={label} selected={value === label} onPress={() => onChange(label)} />)}
    </ScrollView>;
  return <GestureDetector gesture={swipeGesture} touchAction="pan-y"><View accessibilityRole="tablist" style={{ borderRadius: 24, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, overflow: "hidden" }}>{content}</View></GestureDetector>;
}

export function UnderlineTabs<T extends string>({ values, value, onChange, dragOffset, isDragging, positionOverride, pageWidth = 1, labelSize }: { values: readonly T[]; value: T; onChange: (value: T) => void; dragOffset?: SharedValue<number>; isDragging?: SharedValue<boolean>; positionOverride?: SharedValue<number>; pageWidth?: number; labelSize?: number }) {
  const { c } = useUI();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = values.indexOf(value);
  const position = useSharedValue(index);
  // The tab the underline is settling on, moving on the same curve as `position`, so the
  // underline stretches from the tab you leave toward the next one, as it does in
  // SwipeTabs and Explore, instead of sliding as a fixed bar.
  const settled = useSharedValue(index);
  // Same curve as SwipeTabs and Home: 100 to 180 ms by distance, easing out.
  useEffect(() => {
    const distance = Math.abs(index - settled.value);
    settled.value = withTiming(index, { duration: reduced ? 0 : Math.max(100, Math.min(180, distance * 160)), easing: Easing.out(Easing.cubic) });
    if (positionOverride) return;
    position.value = withTiming(index, { duration: reduced ? 0 : Math.max(100, Math.min(180, Math.abs(index - position.value) * 160)), easing: Easing.out(Easing.cubic) });
  }, [index, position, settled, positionOverride, reduced]);
  const indicatorStyle = useAnimatedStyle(() => {
    const currentPosition = positionOverride?.value ?? (dragOffset && isDragging?.value
      ? Math.max(0, Math.min(values.length - 1, index - dragOffset.value / Math.max(pageWidth, 1)))
      : position.value);
    const clampedPosition = Math.max(0, Math.min(values.length - 1, currentPosition));
    const tabWidth = width / Math.max(values.length, 1);
    const left = Math.min(settled.value, clampedPosition) * tabWidth;
    const right = (Math.max(settled.value, clampedPosition) + 1) * tabWidth;
    return { width: right - left, transform: [{ translateX: left }] };
  }, [dragOffset, index, isDragging, pageWidth, position, positionOverride, settled, values.length, width]);
  return <View accessibilityRole="tablist" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: c.border }}>
    {values.map((label) => <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: value === label }} onPress={() => onChange(label)} style={{ flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}><TabLabel label={label} selected={value === label} fontSize={labelSize} /></Pressable>)}
    {width > 0 && <Reanimated.View pointerEvents="none" style={[{ position: "absolute", bottom: -1, left: 0, width: width / values.length, height: 3, borderRadius: 3, backgroundColor: (c.accentFill ?? c.accent) }, indicatorStyle]} />}
  </View>;
}
/**
 * Underline tabs that scroll sideways when they do not fit, each as wide as its label. The
 * underline stretches between tabs unless the pager provides its own selection.
 * The selected tab scrolls into view.
 * `blockGesture` (a page swipe around the bar) yields to the bar's own sideways scroll.
 */
export function ScrollableUnderlineTabs<T extends string>({ values, value, onChange, selection, blockGesture, labelSize = 13 }: { values: readonly T[]; value: T; onChange: (value: T) => void; selection?: SharedValue<number>; blockGesture?: GestureType; labelSize?: number }) {
  const { c } = useUI();
  const reduced = useReducedMotion();
  const index = values.indexOf(value);
  const position = useSharedValue(index);
  const settled = useSharedValue(index);
  const lefts = useSharedValue<number[]>([]);
  const rights = useSharedValue<number[]>([]);
  const measured = useRef<({ x: number; width: number } | undefined)[]>([]);
  const scrollRef = useRef<ScrollView>(null);
  const [viewWidth, setViewWidth] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (selection) return;
    const timing = (distance: number) => ({ duration: reduced ? 0 : Math.max(100, Math.min(180, distance * 160)), easing: Easing.out(Easing.cubic) });
    settled.value = withTiming(index, timing(Math.abs(index - settled.value)));
    position.value = withTiming(index, timing(Math.abs(index - position.value)));
  }, [index, position, settled, selection, reduced]);
  useEffect(() => {
    const tab = measured.current[index];
    if (!ready || !tab || !viewWidth) return;
    scrollRef.current?.scrollTo({ x: Math.max(0, tab.x - (viewWidth - tab.width) / 2), animated: !reduced });
  }, [index, ready, viewWidth, reduced]);
  function measure(tabIndex: number, x: number, width: number) {
    measured.current[tabIndex] = { x, width };
    const all = Array.from({ length: values.length }, (_, item) => measured.current[item]);
    if (all.some((tab) => !tab)) return;
    lefts.value = all.map((tab) => tab!.x);
    rights.value = all.map((tab) => tab!.x + tab!.width);
    setReady(true);
  }
  const indicatorStyle = useAnimatedStyle(() => {
    const edge = (list: number[], at: number) => {
      const last = list.length - 1;
      const base = Math.max(0, Math.min(last, Math.floor(at)));
      const fraction = Math.max(0, Math.min(1, at - base));
      return list[base] + (list[Math.min(last, base + 1)] - list[base]) * fraction;
    };
    if (!lefts.value.length) return { opacity: 0 };
    const current = Math.max(0, Math.min(values.length - 1, selection?.value ?? position.value));
    if (selection) return { opacity: 1, width: rights.value[current] - lefts.value[current], transform: [{ translateX: lefts.value[current] }] };
    const left = Math.min(edge(lefts.value, settled.value), edge(lefts.value, current));
    const right = Math.max(edge(rights.value, settled.value), edge(rights.value, current));
    return { opacity: 1, width: right - left, transform: [{ translateX: left }] };
  }, [selection, position, settled, lefts, rights, values.length]);
  const bar = <ScrollView showsVerticalScrollIndicator={false} ref={scrollRef} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} onLayout={(event) => setViewWidth(event.nativeEvent.layout.width)} style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: c.border }} contentContainerStyle={{ paddingHorizontal: 6 }}>
    <View accessibilityRole="tablist" style={{ flexDirection: "row" }}>
      {values.map((label, tabIndex) => <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: value === label }} onPress={() => { if (selection) selection.value = tabIndex; onChange(label); }} onLayout={(event) => measure(tabIndex, event.nativeEvent.layout.x, event.nativeEvent.layout.width)} style={{ minWidth: 72, minHeight: 46, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 }}><TabLabel label={label} selected={value === label} fontSize={labelSize} /></Pressable>)}
      <Reanimated.View pointerEvents="none" style={[{ position: "absolute", bottom: 0, left: 0, height: 3, borderRadius: 3, backgroundColor: (c.accentFill ?? c.accent) }, indicatorStyle]} />
    </View>
  </ScrollView>;
  return blockGesture ? <GestureDetector gesture={sidewaysScrollerGesture(blockGesture)}>{bar}</GestureDetector> : bar;
}
export function TabLabel({ label, selected, fontSize = 13 }: { label: string; selected: boolean; fontSize?: number }) {
  const t = useStrings();
  const { c } = useUI();
  return <Text numberOfLines={1} style={{ color: selected ? c.text : c.muted, fontSize, fontWeight: selected ? "800" : "600" }}>{t(label)}</Text>;
}
// Delay building long option lists until their modal actually renders.
function FilterOptions({ popover, values, value, display, select }: {
  popover: boolean; values: readonly string[]; value: string; display: (option: string) => string; select: (option: string) => void;
}) {
  const { c, s } = useUI();
  const Option = popover ? Pressable : SheetPressable;
  return values.map((option) => <Option key={option} accessibilityRole="button" accessibilityState={{ selected: option === value }} onPress={() => select(option)} style={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: c.border }}><Text style={[s.body, { color: option === value ? c.accent : c.text }]}>{display(option)}</Text>{option === value && <Icon name="checkmark" color={c.accent} size={18} />}</Option>);
}

/** `iconOnly` leaves just the funnel, for a header row that also holds other menus. */
export function FilterButton({ open, active = false, label = "Filter", accessibilityLabel, iconOnly = false, onPress }: { open: boolean; active?: boolean; label?: string; accessibilityLabel?: string; iconOnly?: boolean; onPress: () => void }) {
  const { c } = useUI();
  const selected = open || active;
  if (iconOnly) return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? `${open ? "Hide" : "Show"} ${label.toLowerCase()}`} accessibilityState={{ expanded: open, selected: active }} onPress={onPress} hitSlop={4} style={({ pressed }) => ({ width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: selected ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}>
    <Icon name="funnel-outline" size={16} color={selected ? c.accent : c.muted} />
  </Pressable>;
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? `${open ? "Hide" : "Show"} ${label.toLowerCase()}`} accessibilityState={{ expanded: open, selected: active }} onPress={onPress} style={({ pressed }) => ({ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: 18, backgroundColor: selected ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}>
    <Icon name="funnel-outline" size={16} color={selected ? c.accent : c.muted} />
    <Text style={{ color: c.text, fontSize: 13, fontWeight: "700" }}>{label}</Text>
    <Icon name="chevron-down" size={14} color={c.muted} />
  </Pressable>;
}
/**
 * `icon` goes before the value on the button; `display` words a value for people (the value itself stays what onChange receives).
 * `variant="header"` draws the value as the section's heading (the Library section-header size) with its arrow, instead of a pill.
 */
export function FilterMenu({ label: rawLabel, values, value, onChange, icon, display: format = (option) => option, variant = "pill", preferPopover = false }: { preferPopover?: boolean; label: string; values: readonly string[]; value: string; onChange: (value: string) => void; icon?: IconName; display?: (value: string) => string; variant?: "pill" | "header" }) {
  const { c, s } = useUI();
  const reducedMotion = useReducedMotion();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const t = useStrings();
  const label = t(rawLabel);
  const display = (option: string) => t(format(option));
  const popover = preferPopover || opensAsPopover(values.length);
  const button = useRef<View>(null);
  // A short list opens as a menu right under its button, centred on it, so the choices are where the thumb already is; see menu-style.
  const [anchor, setAnchor] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  // The menu animates itself: the Modal's own "fade" plays as a slide down from the top on some
  // Android phones, so the Modal has no animation and this fades and scales the menu out of the
  // spot under its button instead. Nothing moves vertically.
  const [reveal] = useState(() => new Animated.Value(0));
  const openMenu = () => {
    if (!popover) { setOpen(true); return; }
    button.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      reveal.setValue(reducedMotion ? 1 : 0);
      setOpen(true);
      if (!reducedMotion) Animated.timing(reveal, { toValue: 1, duration: 150, useNativeDriver: true }).start();
    });
  };
  const closeMenu = () => {
    if (!popover || reducedMotion) { setOpen(false); return; }
    Animated.timing(reveal, { toValue: 0, duration: 110, useNativeDriver: true }).start(() => setOpen(false));
  };
  const trigger = variant === "header" ? <Pressable ref={button} accessibilityRole="button" accessibilityLabel={`${label}: ${display(value)}`} accessibilityState={{ expanded: open }} onPress={openMenu} hitSlop={{ top: 6, bottom: 6 }} style={({ pressed }) => ({ minHeight: 36, alignSelf: "flex-start", maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.65 : 1 })}><Text accessibilityRole="header" numberOfLines={1} style={s.sectionTitle}>{display(value)}</Text><Icon name="chevron-down" size={18} color={c.muted} /></Pressable>
    : <Pressable ref={button} accessibilityRole="button" accessibilityLabel={`${label}: ${display(value)}`} accessibilityState={{ expanded: open }} onPress={openMenu} style={({ pressed }) => ({ minHeight: 36, maxWidth: "100%", flexShrink: 1, borderRadius: 18, backgroundColor: open ? c.accentSoft : c.surface, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, opacity: pressed ? 0.7 : 1 })}>{icon && <Icon name={icon} size={16} color={open ? c.accent : c.muted} />}<Text numberOfLines={1} style={{ color: c.text, fontSize: 13, fontWeight: "700", flexShrink: 1 }}>{display(value)}</Text><Icon name="chevron-down" size={14} color={c.muted} /></Pressable>;
  const options = <FilterOptions popover={popover} values={values} value={value} display={display} select={(option) => { onChange(option); closeMenu(); }} />;
  if (popover && anchor) {
    const menuWidth = Math.min(220, windowWidth - 32);
    const left = Math.max(16, Math.min(windowWidth - menuWidth - 16, anchor.x + anchor.width / 2 - menuWidth / 2));
    const top = anchor.y + anchor.height + 6;
    return <>{trigger}
      <Modal visible={open} transparent statusBarTranslucent animationType="none" onRequestClose={closeMenu}>
        <Pressable accessibilityLabel={`Close ${label}`} onPress={closeMenu} style={{ flex: 1 }}>
          <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "#00000066", opacity: reveal }} />
          <Animated.View style={{ position: "absolute", top, left, width: menuWidth, maxHeight: Math.max(160, Math.min(400, windowHeight - top - 24)), borderRadius: 16, backgroundColor: c.surface, paddingHorizontal: 16, paddingVertical: 4, elevation: 8, opacity: reveal, transformOrigin: "top center", transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }}>
            <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>{options}</ScrollView>
          </Animated.View>
        </Pressable>
      </Modal>
    </>;
  }
  return <>{trigger}
    <SheetModal visible={open} onClose={() => setOpen(false)} closeLabel={`Close ${label}`} grabber><View style={{ backgroundColor: c.background, padding: 20, paddingTop: 24, paddingBottom: 35, borderTopLeftRadius: 20, borderTopRightRadius: 20, gap: 5 }}><Text style={[s.sectionTitle, { marginBottom: 8 }]}>{label}</Text><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} style={{ maxHeight: 440 }}>{options}</ScrollView></View></SheetModal>
  </>;
}
export function Progress({ value }: { value: number }) {
  const { c } = useUI();
  return <View accessible accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(Math.max(0, Math.min(1, value)) * 100) }} style={{ height: 5, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}><View style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: 5, backgroundColor: (c.accentFill ?? c.accent) }} /></View>;
}
export function Notice() {
  const { notice, noticeId, noticeUndo } = useNotices();
  const { showNotice, dismissNotice, pauseNotice } = useNoticeActions();
  const { c, s } = useUI();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [undoingAction, setUndoingAction] = useState<(() => void | Promise<void>) | null>(null);
  const pendingUndos = useRef(new Set<() => void | Promise<void>>());
  const undoing = Boolean(noticeUndo && undoingAction === noticeUndo);
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(8));
  const translateX = useSharedValue(0);
  const dismissing = useSharedValue(false);
  useEffect(() => {
    translateX.set(0);
    dismissing.set(false);
    if (!notice) return;
    if (reducedMotion) { opacity.setValue(1); translateY.setValue(0); return; }
    opacity.setValue(0);
    translateY.setValue(8);
    const fadeIn = Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]);
    const animation = fadeIn;
    animation.start();
    return () => animation.stop();
  }, [dismissing, notice, noticeId, opacity, reducedMotion, translateX, translateY]);
  const swipe = Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-12, 12])
    .onUpdate(({ translationX }) => {
      if (!dismissing.value) translateX.set(translationX);
    })
    .onFinalize(({ translationX, velocityX }, success) => {
      if (dismissing.value) return;
      const distance = Math.abs(translationX);
      const fling = distance >= 16 && velocityX * Math.sign(translationX) >= 650;
      if (!success || (distance < 64 && !fling)) {
        translateX.set(withTiming(0, { duration: reducedMotion ? 0 : 150 }));
        return;
      }
      dismissing.set(true);
      translateX.set(withTiming(Math.sign(translationX) * width, { duration: reducedMotion ? 0 : 170 }, (finished) => {
        if (finished) scheduleOnRN(dismissNotice, noticeId);
      }));
    });
  const swipeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
    opacity: 1 - Math.min(1, Math.abs(translateX.value) / Math.max(1, width)),
  }));
  if (!notice) return null;
  async function undo() {
    if (!noticeUndo || pendingUndos.current.has(noticeUndo)) return;
    const action = noticeUndo;
    pendingUndos.current.add(action);
    setUndoingAction(() => action);
    const resume = pauseNotice();
    try { await action(); if (resume()) dismissNotice(); }
    catch { if (resume()) showNotice("Could not undo that change."); }
    finally { pendingUndos.current.delete(action); setUndoingAction(current => current === action ? null : current); }
  }
  return <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + 72, alignItems: "center", paddingHorizontal: 16 }}>
    <GestureDetector gesture={swipe} touchAction="pan-y">
      <Reanimated.View style={[{ maxWidth: 560, width: "100%" }, swipeStyle]}>
        <Animated.View style={{ opacity, transform: [{ translateY }], minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
          {/* Frosted like the header and navbar: the page shows through it, blurred. No elevation: Android draws a
              shadow through a translucent view as a dark box. */}
          <FloatingGlass />
          <Icon name="checkmark-circle" color={c.accent} size={19} />
          <Text accessibilityLiveRegion="polite" accessibilityActions={[{ name: "dismiss", label: "Dismiss update" }]} onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === "dismiss") dismissNotice(noticeId);
          }} numberOfLines={2} style={[s.small, { flex: 1, color: c.text }]}>{notice}</Text>
          {noticeUndo && <Pressable accessibilityRole="button" accessibilityLabel="Undo this change" accessibilityState={{ disabled: undoing }} disabled={undoing} onPress={() => void undo()} style={({ pressed }) => ({ minWidth: 48, minHeight: 48, justifyContent: "center", alignItems: "center", opacity: undoing || pressed ? 0.55 : 1 })}><Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>{undoing ? "Undoing…" : "Undo"}</Text></Pressable>}
        </Animated.View>
      </Reanimated.View>
    </GestureDetector>
  </View>;
}
/**
 * A sideways rail of posters. Short (one AniList page), so every poster stays attached: clipping detached posters
 * scrolled off to the side, and on Android expo-image can come back from that blank (a gray poster) until remounted.
 */
export const PosterRail = memo(function PosterRail({ items }: { items: Anime[] }) {
  const { s } = useUI();
  return <ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={132} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 16, paddingHorizontal: 20, alignItems: "flex-start" }}>
    {items.map((item) => <Pressable key={item.id} accessibilityRole="link" accessibilityLabel={`Open ${item.title}`} onPress={() => router.push(`/anime/${item.id}`)} style={({ pressed }) => ({ width: 116, gap: 8, opacity: pressed ? 0.65 : 1 })}><Poster anime={item} large /><Text numberOfLines={2} style={s.cardTitle}>{item.title}</Text></Pressable>)}
  </ScrollView>;
});
export function PosterRailSkeleton({ columns = 2 }: { columns?: number } = {}) {
  const { c } = useUI();
  const { columns: shown, width: posterWidth } = usePosterGrid(columns);
  return <LoadingGroup label="Loading anime" style={{ flexDirection: "row", flexWrap: "wrap", gap: POSTER_GRID_GAP }}>{Array.from({ length: shown }, (_, item) => <View key={item} style={{ width: posterWidth, gap: 9 }}><SkeletonBlock style={{ width: posterWidth, aspectRatio: 0.72, borderRadius: 12, backgroundColor: c.surface }} /><SkeletonBlock style={{ width: item === shown - 1 ? 50 : 68, height: 10, borderRadius: 6 }} /></View>)}</LoadingGroup>;
}
export function Artwork({ item, height = 180 }: { item: Anime; height?: number }) {
  const { c } = useUI();
  return <View style={{ height, borderRadius: 16, overflow: "hidden", backgroundColor: c.surface }}><FadeImage source={item.cover ? { uri: item.cover } : require("../../assets/brand/icon.png")} contentFit="cover" contentPosition="top" accessibilityLabel={`${item.title} artwork`} style={{ width: "100%", height: "100%" }} /></View>;
}
/**
 * The wide image at the top of a page. `backdrop` is for a show with no banner of its own: its
 * poster is shown sharply behind the header, so every page has artwork without a banner
 * having to be uploaded for each of thousands of titles. It is decoration, so screen readers skip it.
 */
/** `cacheKey` keeps a signed banner link, which changes on every request, on the same cached image. */
export function FullBleedBanner({ uri, label, height = 250, backdrop = false, cacheKey, transition }: { uri: string; label: string; height?: number; backdrop?: boolean; cacheKey?: string; transition?: number }) {
  const { c } = useUI();
  const recovery = useImageRecovery(uri);
  const fade = useMediaTransition(cacheKey ?? uri);
  return <View style={{ height, width: "100%", overflow: "hidden", backgroundColor: c.surface }}>
    <Image key={`${cacheKey ?? uri}:${recovery.attempt}`} source={cacheKey ? { uri, cacheKey } : { uri }}
      onLoadStart={recovery.onLoadStart} onLoad={recovery.onLoad} onDisplay={() => { markMediaSeen(cacheKey ?? uri); recovery.onDisplay(); }} onError={recovery.onError}
      contentFit="cover" contentPosition={backdrop ? "top" : "center"} cachePolicy="memory-disk" priority="high" transition={transition ?? fade}
      accessible={!backdrop} accessibilityLabel={backdrop ? undefined : label} style={{ position: "absolute", inset: 0 }} />
    <LinearGradient pointerEvents="none" colors={backdrop ? ["#00000018", "#00000000"] : ["#00000040", "#00000000"]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: backdrop ? 28 : 82 }} />
    <LinearGradient pointerEvents="none" colors={[`${c.background}00`, `${c.background}${backdrop ? "0D" : "4D"}`, c.background]} locations={[0, 0.58, 1]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: backdrop ? 44 : 132 }} />
  </View>;
}
export function IconButton({ name, label, onPress }: { name: Parameters<typeof Icon>[0]["name"]; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ width: 48, height: 48, justifyContent: "center", alignItems: "center", opacity: pressed ? 0.5 : 1 })}><Icon name={name} /></Pressable>;
}
