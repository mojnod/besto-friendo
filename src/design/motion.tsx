import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  View,
  type ViewStyle,
} from "react-native";

export const motion = {
  pressIn: 60,
  pressOut: 100,
  enter: 160,
  exit: 120,
  swipeDistance: 56,
} as const;

const ANIMATIONS_KEY = "besto:animations:v1";

/** Animation is off when the phone asks for less motion or the member turned it off in Besto Friendo. */
export function reducedMotionFor(phoneReduced: boolean, appOff: boolean): boolean {
  return phoneReduced || appOff;
}

/** The stored in-app choice: only an explicit "off" turns animation off. */
export function animationsOffFromStorage(value: string | null): boolean {
  return value === "off";
}

// Animate only opacity/transform. Native builds run these off the JS thread.
// Start with motion disabled until the accessibility preference is known.
const ReducedMotionContext = createContext(true);
const AnimationSettingContext = createContext<{ enabled: boolean; phoneReduced: boolean; setEnabled: (enabled: boolean) => void }>({
  enabled: true,
  phoneReduced: false,
  setEnabled: () => {},
});
// False until the preference has been read once, so an entrance waits instead of playing
// (or flashing) on the placeholder value.
const MotionReadyContext = createContext(true);
export function MotionProvider({ children }: PropsWithChildren) {
  const [phoneReduced, setReduced] = useState(true);
  const [appOff, setAppOff] = useState(false);
  const [ready, setReady] = useState(false);
  const setEnabled = useCallback((enabled: boolean) => {
    setAppOff(!enabled);
    void AsyncStorage.setItem(ANIMATIONS_KEY, enabled ? "on" : "off").catch(() => undefined);
  }, []);
  useEffect(() => {
    let active = true;
    const phone = AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduced(value);
      })
      .catch(() => {});
    const saved = AsyncStorage.getItem(ANIMATIONS_KEY)
      .then((value) => {
        if (active) setAppOff(animationsOffFromStorage(value));
      })
      .catch(() => {});
    void Promise.all([phone, saved]).then(() => {
      if (active) setReady(true);
    });
    const listener = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      active = false;
      listener.remove();
    };
  }, []);
  const reduced = reducedMotionFor(phoneReduced, appOff);
  const setting = useMemo(() => ({ enabled: !appOff, phoneReduced, setEnabled }), [appOff, phoneReduced, setEnabled]);
  return (
    <ReducedMotionContext.Provider value={reduced}>
      <AnimationSettingContext.Provider value={setting}>
        <MotionReadyContext.Provider value={ready}>{children}</MotionReadyContext.Provider>
      </AnimationSettingContext.Provider>
    </ReducedMotionContext.Provider>
  );
}
/** The Animations switch in Appearance: whether Besto Friendo animates, and whether the phone's own setting already says no. */
export function useAnimationSetting() {
  return useContext(AnimationSettingContext);
}
export function useReducedMotion() {
  return useContext(ReducedMotionContext);
}
export function useMotionReady() {
  return useContext(MotionReadyContext);
}
export function Entrance({
  children,
  style,
}: PropsWithChildren<{ style?: ViewStyle }>) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) {
      progress.stopAnimation();
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: motion.enter,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, reduced]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [6, 0],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

// Everything FadeInOnce has drawn this session, so an item only ever fades in the first time.
const SHOWN_LIMIT = 4000;
const shown = new Set<string>();

/**
 * A list item or block that fades in the first time it appears this session, and draws at once every time after:
 * scrolling back up, or a list that recycles its rows, never fades the same thing twice, so it stays quick.
 */
export function FadeInOnce({ id, style, children }: PropsWithChildren<{ id: string; style?: ViewStyle }>) {
  const [first] = useState(() => {
    if (shown.has(id)) return false;
    if (shown.size >= SHOWN_LIMIT) shown.delete(shown.values().next().value!);
    shown.add(id);
    return true;
  });
  return first ? <Entrance style={style}>{children}</Entrance> : <View style={style}>{children}</View>;
}

export function StepTransition({
  children,
  changeKey,
  direction = 1,
  style,
}: PropsWithChildren<{ changeKey: string | number; direction?: -1 | 1; style?: ViewStyle }>) {
  const reduced = useReducedMotion();
  const ready = useMotionReady();
  const [progress] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!ready) return;
    progress.stopAnimation();
    if (reduced) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: motion.enter,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [changeKey, direction, progress, reduced, ready]);
  return <Animated.View style={[style, {
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1], extrapolate: "clamp" }),
    transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [direction * 16, 0] }) }],
  }]}>{children}</Animated.View>;
}

/**
 * Fades and rises into place, later for a higher `index`, so a screen builds top to bottom.
 * Replays when `changeKey` changes. `fade={false}` keeps it opaque for a pure scale pop.
 */
export function Reveal({
  children,
  index = 0,
  changeKey,
  distance = 8,
  scaleFrom = 1,
  fade = true,
  style,
}: PropsWithChildren<{ index?: number; changeKey?: string | number | boolean; distance?: number; scaleFrom?: number; fade?: boolean; style?: ViewStyle }>) {
  const reduced = useReducedMotion();
  const ready = useMotionReady();
  const [progress] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!ready) return;
    progress.stopAnimation();
    if (reduced) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.sequence([
      Animated.delay(Math.max(0, Math.min(index, 3)) * 16),
      Animated.timing(progress, {
        toValue: 1,
        duration: motion.enter,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [ready, reduced, changeKey, index, progress]);
  return <Animated.View style={[style, {
    opacity: fade ? progress.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1], extrapolate: "clamp" }) : 1,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [scaleFrom, 1] }) },
    ],
  }]}>{children}</Animated.View>;
}

/** A thin bar that grows and shrinks smoothly to `value` (0 to 1) instead of jumping. */
export function ProgressBar({ value, color, track, height = 3 }: { value: number; color: string; track: string; height?: number }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(value));
  useEffect(() => {
    if (reduced) {
      progress.setValue(value);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: value,
      duration: motion.enter,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [value, reduced, progress]);
  return <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={{ height, backgroundColor: track, overflow: "hidden" }}>
    <Animated.View style={{ height, backgroundColor: color, transformOrigin: "left center", transform: [{ scaleX: progress }] }} />
  </View>;
}

/** Drifts its content in slowly, so a still hero image has life. Static under reduced motion. */
export function SlowZoom({ children, style, to = 1.08, duration = 18000 }: PropsWithChildren<{ style?: ViewStyle; to?: number; duration?: number }>) {
  const reduced = useReducedMotion();
  const ready = useMotionReady();
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!ready || reduced) {
      scale.setValue(1);
      return;
    }
    const animation = Animated.timing(scale, {
      toValue: to,
      duration,
      easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [ready, reduced, scale, to, duration]);
  return <Animated.View pointerEvents="none" style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

export function usePressMotion() {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) {
      scale.stopAnimation();
      scale.setValue(1);
    }
    return () => scale.stopAnimation();
  }, [scale, reduced]);
  function animate(toValue: number) {
    if (reduced) return;
    Animated.timing(scale, {
      toValue,
      duration: toValue < 1 ? motion.pressIn : motion.pressOut,
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    }).start();
  }
  return {
    scale,
    onPressIn: () => animate(0.98),
    onPressOut: () => animate(1),
  };
}

/**
 * The toggle "pop" first made for the social feed's like: an icon dips and settles,
 * and a count fades back in. It plays whenever `trigger` changes (not on first render), so every
 * like, upvote and status toggle in the app moves the same way. `kind="fade"` is for the count.
 */
export function Pop({ trigger, kind = "scale", style, children }: PropsWithChildren<{ trigger: string | number | boolean; kind?: "scale" | "fade"; style?: ViewStyle }>) {
  const reduced = useReducedMotion();
  const [value] = useState(() => new Animated.Value(1));
  const prior = useRef(trigger);
  useEffect(() => {
    const changed = prior.current !== trigger;
    prior.current = trigger;
    value.stopAnimation();
    if (reduced) { value.setValue(1); return; }
    if (!changed) return;
    const native = Platform.OS !== "web";
    if (kind === "fade") {
      value.setValue(0.35);
      Animated.timing(value, { toValue: 1, duration: 120, useNativeDriver: native, isInteraction: false }).start();
      return;
    }
    value.setValue(0.9);
    Animated.spring(value, { toValue: 1, damping: 18, stiffness: 380, mass: 0.45, useNativeDriver: native, isInteraction: false }).start();
  }, [trigger, kind, reduced, value]);
  useEffect(() => () => value.stopAnimation(), [value]);
  return <Animated.View style={[style, kind === "fade" ? { opacity: value } : { transform: [{ scale: value }] }]}>{children}</Animated.View>;
}
