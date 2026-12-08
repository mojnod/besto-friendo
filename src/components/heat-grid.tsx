import { useCallback, useEffect, useState } from "react";
import { Animated, Platform, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { HEAT_ROWS, heatCellAt, heatCellSize } from "../data/heat-grid";
import { useReducedMotion } from "../design/motion";
import { introWindow, sweepOpacity, useIntro, useSweep, useTapPicker } from "./chart-motion";

export type HeatCell = {
  key: string;
  color: string;
  /** What the day holds (points, events), for the readout. */
  amount: number;
  /** A day outside the grid's range (the future): drawn blank and cannot be picked. */
  off?: boolean;
  title?: string;
};

/**
 * A grid of days, seven rows by a column per week, shared by Anime Days and Recent Activity.
 *   - Loading: the squares sit dim and a soft light sweeps across the weeks until the data arrives.
 *   - Arriving: the weeks rise into place from the left, one after another, once the page is in view.
 *   - Tap a day: it gets a ring and `onPick` is told what to say about it; tap it again, or wait, to let go.
 * Only a tap is taken, so a sideways swipe still changes the profile's tab. Reduce Motion shows the final state.
 */
export function HeatGrid({ columns, width, gap = 2, radius = 2, loading = false, active = true, ringColor, describe, onPick, accessibilityLabel }: {
  columns: HeatCell[][];
  width: number;
  gap?: number;
  radius?: number;
  loading?: boolean;
  /** Whether the page holding the grid is in view; the arrival waits for it. */
  active?: boolean;
  ringColor: string;
  describe: (cell: HeatCell) => string;
  onPick?: (readout: string | null) => void;
  accessibilityLabel: string;
}) {
  const reduced = useReducedMotion();
  const count = columns.length;
  const size = heatCellSize(width, count, gap);
  const height = size * HEAT_ROWS + gap * (HEAT_ROWS - 1);
  const intro = useIntro(active && !loading);
  // Only while its page is in view. A page beside the one showing is built too, and a grid there can be "loading"
  // for as long as the member stays where they are (activity is read when its tab is opened), so a sweep that ran
  // regardless kept the native animation loop going under every other tab, and the Followers tab, next door,
  // scrolled badly.
  const sweeping = loading && active;
  const sweep = useSweep(sweeping);
  const resolve = useCallback((x: number, y: number) => {
    const index = heatCellAt(x, y, width, count, gap);
    if (index == null) return null;
    const cell = columns[Math.floor(index / HEAT_ROWS)]?.[index % HEAT_ROWS];
    return cell && !cell.off ? index : null;
  }, [columns, width, count, gap]);
  const { picked, gesture } = useTapPicker(resolve);
  const pickedCell = picked != null ? columns[Math.floor(picked / HEAT_ROWS)]?.[picked % HEAT_ROWS] : undefined;
  const readout = pickedCell ? describe(pickedCell) : null;
  useEffect(() => { onPick?.(readout); }, [readout, onPick]);
  if (!(size > 0)) return null;
  return <GestureDetector gesture={gesture}>
    <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={{ width, height }}>
      <View pointerEvents="none" style={{ flexDirection: "row", gap }}>
        {columns.map((column, columnIndex) => {
          const position = count > 1 ? columnIndex / (count - 1) : 0;
          const arrival = introWindow(intro, position);
          const opacity = loading ? (reduced || !sweeping ? 0.55 : sweepOpacity(sweep, position)) : arrival.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] });
          const lift = arrival.interpolate({ inputRange: [0, 1], outputRange: [loading ? 0 : 6, 0] });
          return <Animated.View key={column[0]?.key ?? columnIndex} style={{ gap, opacity, transform: [{ translateY: lift }] }}>
            {column.map((cell) => <View key={cell.key} style={{ width: size, height: size, borderRadius: radius, backgroundColor: cell.off ? "transparent" : cell.color }} />)}
          </Animated.View>;
        })}
      </View>
      {picked != null && pickedCell && <PickRing key={picked} left={Math.floor(picked / HEAT_ROWS) * (size + gap)} top={(picked % HEAT_ROWS) * (size + gap)} size={size} radius={radius} color={ringColor} />}
    </View>
  </GestureDetector>;
}

/** The ring around the picked day: it pops in slightly large and settles. */
function PickRing({ left, top, size, radius, color }: { left: number; top: number; size: number; radius: number; color: string }) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(reduced ? 1 : 1.9));
  useEffect(() => {
    if (reduced) { scale.setValue(1); return; }
    const animation = Animated.spring(scale, { toValue: 1, damping: 11, stiffness: 320, mass: 0.5, useNativeDriver: Platform.OS !== "web", isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [reduced, scale]);
  const outset = 2;
  return <Animated.View pointerEvents="none" style={{ position: "absolute", left: left - outset, top: top - outset, width: size + outset * 2, height: size + outset * 2, borderRadius: radius + outset, borderWidth: 2, borderColor: color, transform: [{ scale }] }} />;
}
