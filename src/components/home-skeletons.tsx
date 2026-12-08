import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Animated, StyleSheet, type StyleProp, View, type ViewStyle, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { withAlpha } from "../data/chart-colors";
import { useReducedMotion } from "../design/motion";
import { useTheme } from "../design/theme";
import { useUI } from "../design/ui";
import { useSweep } from "./chart-motion";

const SHIMMER_WIDTH = 224;
/**
 * A soft bell of light across the sweep: 13 stops on a raised-cosine curve, so the highlight has no visible corners.
 * The peak is faint, which leaves only a dozen or so 8-bit alpha levels across the band; dithering (on, below) is what
 * keeps those levels from showing as stripes.
 */
const SHIMMER_PEAK = 0.06;
const SHIMMER_STOPS = 13;
function shimmerColors(gray: string) {
  const colors = Array.from({ length: SHIMMER_STOPS }, (_, index) => {
    const t = index / (SHIMMER_STOPS - 1);
    return withAlpha(gray, SHIMMER_PEAK * (0.5 - 0.5 * Math.cos(2 * Math.PI * t)));
  });
  return colors as unknown as readonly [string, string, ...string[]];
}
const DARK_SURFACE_SHIMMER = shimmerColors("#B0B0B0");
const LIGHT_SURFACE_SHIMMER = shimmerColors("#555555");
const SkeletonSweep = createContext<{ sweep: Animated.Value; width: number; colors: readonly [string, string, ...string[]] } | null>(null);

export function SkeletonAnimation({ children, active = true }: { children: ReactNode; active?: boolean }) {
  const { width } = useWindowDimensions();
  const { dark } = useTheme();
  const reduced = useReducedMotion();
  const sweep = useSweep(active, 2300);
  const motion = useMemo(() => {
    if (reduced || !active) return null;
    return { sweep, width, colors: dark ? DARK_SURFACE_SHIMMER : LIGHT_SURFACE_SHIMMER };
  }, [active, dark, reduced, sweep, width]);
  return <SkeletonSweep.Provider value={motion}>{children}</SkeletonSweep.Provider>;
}

export function SkeletonBlock({ style, sweepOffset = 0 }: { style?: StyleProp<ViewStyle>; sweepOffset?: number }) {
  const { c } = useUI();
  const motion = useContext(SkeletonSweep);
  const translateX = useMemo(() => motion?.sweep.interpolate({ inputRange: [0, 1.3], outputRange: [-SHIMMER_WIDTH - sweepOffset, motion.width + 40 - sweepOffset] }), [motion, sweepOffset]);
  return <View accessible={false} style={[{ backgroundColor: c.surface }, style, { overflow: "hidden" }]}>
    {motion && translateX && <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: SHIMMER_WIDTH, transform: [{ translateX }] }}>
      <LinearGradient colors={motion.colors} dither start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
    </Animated.View>}
  </View>;
}

export function LoadingGroup({ label, children, style, active }: { label: string; children: ReactNode; style?: StyleProp<ViewStyle>; active?: boolean }) {
  return <SkeletonAnimation active={active}><View accessibilityLabel={label} accessibilityState={{ busy: true }} accessible style={style}>{children}</View></SkeletonAnimation>;
}

export function PosterGridSkeleton({ label, columns = 4, rows = 2, posterWidth, showTitles = false, section = false, aspectRatio = 0.7, active }: {
  label: string; columns?: number; rows?: number; posterWidth?: number; showTitles?: boolean; section?: boolean; aspectRatio?: number; active?: boolean;
}) {
  return <LoadingGroup label={label} active={active} style={{ gap: 10 }}>
    {section && <View style={{ height: 46, justifyContent: "center" }}><SkeletonBlock style={{ width: "32%", height: 17, borderRadius: 6 }} /></View>}
    {Array.from({ length: rows }, (_, row) => <View key={row} style={{ flexDirection: "row", gap: 8 }}>
      {Array.from({ length: columns }, (_, column) => <View key={column} style={posterWidth == null ? { flex: 1, minWidth: 0, gap: 4 } : { width: posterWidth, gap: 4 }}>
        <SkeletonBlock sweepOffset={column * 84} style={{ width: "100%", aspectRatio, borderRadius: 8 }} />
        {showTitles && <View style={{ height: 28, gap: 5, paddingTop: 2 }}><SkeletonBlock sweepOffset={column * 84} style={{ width: "88%", height: 8, borderRadius: 4 }} /><SkeletonBlock sweepOffset={column * 84} style={{ width: "58%", height: 8, borderRadius: 4 }} /></View>}
      </View>)}
    </View>)}
  </LoadingGroup>;
}

export function RankingCardsSkeleton({ label, layout, rows = 2, active }: { label: string; layout: "profile" | "featured" | "chart"; rows?: number; active?: boolean }) {
  const { c } = useUI();
  const { dark } = useTheme();
  const fill = layout === "chart" ? c.surface : withAlpha(dark ? "#B0B0B0" : "#555555", 0.075);
  return <LoadingGroup label={label} active={active} style={{ gap: layout === "featured" ? 18 : 10 }}>
    {Array.from({ length: rows }, (_, row) => <View key={row} style={layout === "chart" ? { gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border } : { gap: 8, padding: layout === "profile" ? 11 : 12, borderRadius: 14, backgroundColor: c.surface }}>
      <View style={{ minHeight: layout === "profile" ? 38 : 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flex: 1, gap: 5 }}><SkeletonBlock style={{ width: row ? "64%" : "51%", height: 13, borderRadius: 5, backgroundColor: fill }} />
        {layout === "profile" && <SkeletonBlock style={{ width: "29%", height: 8, borderRadius: 4, backgroundColor: fill }} />}</View>
        <SkeletonBlock sweepOffset={260} style={{ width: layout === "profile" ? 12 : 23, height: 10, borderRadius: 4, backgroundColor: fill }} />
      </View>
      {layout === "chart" && <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><SkeletonBlock style={{ width: 20, height: 20, borderRadius: 10 }} /><SkeletonBlock sweepOffset={26} style={{ width: 95, height: 9, borderRadius: 4 }} /><View style={{ flex: 1 }} /><SkeletonBlock sweepOffset={260} style={{ width: 52, height: 9, borderRadius: 4 }} /></View>}
      <View style={{ flexDirection: "row", gap: layout === "profile" ? 8 : 6 }}>
        {Array.from({ length: layout === "chart" ? 5 : 4 }, (_, column) => <SkeletonBlock key={column} sweepOffset={column * 67} style={[layout === "profile" ? { flex: 1, aspectRatio: 0.7 } : { width: 56, height: 80 }, { borderRadius: 6, backgroundColor: fill }]} />)}
      </View>
      {layout === "featured" && <SkeletonBlock style={{ width: "48%", height: 10, borderRadius: 4, backgroundColor: fill }} />}
    </View>)}
  </LoadingGroup>;
}

export function DirectoryRowsSkeleton({ label, kind, rows = 3 }: { label: string; kind: "studio" | "list"; rows?: number }) {
  const { c, s } = useUI();
  return <LoadingGroup label={label}>
    {Array.from({ length: rows }, (_, row) => <View key={row} style={kind === "list" ? s.feature : { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 11, borderBottomWidth: 1, borderBottomColor: c.border }}>
      <SkeletonBlock style={{ width: 20, height: 20, borderRadius: 5 }} />
      <View style={{ flex: 1, gap: 6 }}><SkeletonBlock sweepOffset={34} style={{ width: row % 2 ? "51%" : "69%", height: 13, borderRadius: 5 }} />
      {kind === "list" && <SkeletonBlock sweepOffset={34} style={{ width: "39%", height: 9, borderRadius: 4 }} />}</View>
      <SkeletonBlock sweepOffset={270} style={{ width: kind === "studio" ? 38 : 12, height: 9, borderRadius: 4 }} />
    </View>)}
  </LoadingGroup>;
}

export function PostSkeleton({ label, artwork, style }: { label: string; artwork?: "poster" | "wide"; style?: StyleProp<ViewStyle> }) {
  return <LoadingGroup label={label} style={[{ width: "100%", maxWidth: 620, alignSelf: "center", gap: 18 }, style]}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <SkeletonBlock style={{ width: 42, height: 42, borderRadius: 21 }} />
      <View style={{ flex: 1, gap: 7 }}><SkeletonBlock style={{ width: "40%", height: 13, borderRadius: 6 }} /><SkeletonBlock style={{ width: "22%", height: 9, borderRadius: 4 }} /></View>
    </View>
    {artwork === "wide" && <SkeletonBlock style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: 14 }} />}
    <View style={{ flexDirection: "row", gap: 16 }}>
      <View style={{ flex: 1, gap: 11 }}>
        <SkeletonBlock style={{ width: "62%", height: 20, borderRadius: 8, marginBottom: 4 }} />
        <SkeletonBlock style={{ width: "100%", height: 11, borderRadius: 5 }} />
        <SkeletonBlock style={{ width: "91%", height: 11, borderRadius: 5 }} />
        <SkeletonBlock style={{ width: "73%", height: 11, borderRadius: 5 }} />
      </View>
      {artwork === "poster" && <SkeletonBlock style={{ width: 76, height: 108, borderRadius: 9 }} />}
    </View>
    <SkeletonBlock style={{ width: "58%", height: 12, borderRadius: 6 }} />
  </LoadingGroup>;
}

export function PeopleSkeleton({ label = "Loading people", follow = false, compatibility = false, inset = 0, active, rows = 3, menu = false }: {
  label?: string; follow?: boolean; compatibility?: boolean; inset?: number; active?: boolean; rows?: number; menu?: boolean;
}) {
  const { c } = useUI();
  const { width } = useWindowDimensions();
  const outline = withAlpha(c.text, 0.08);
  const right = Math.min(width, 620) - (inset || 20) * 2;
  return <LoadingGroup label={label} active={active} style={{ marginHorizontal: inset }}>
    {Array.from({ length: rows }, (_, row) => {
      const offset = row * 18;
      return <View key={row} style={{ minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12 }}>
        <SkeletonBlock sweepOffset={offset} style={{ width: 44, height: 44, borderRadius: 22 }} />
        <View style={{ flex: 1, gap: 7 }}>
          <SkeletonBlock sweepOffset={offset + 56} style={{ width: row === 1 ? "57%" : "74%", height: 12, borderRadius: 6 }} />
          <SkeletonBlock sweepOffset={offset + 58} style={{ width: "42%", height: 8, borderRadius: 4 }} />
        </View>
        {compatibility && <SkeletonBlock sweepOffset={offset + right - (follow ? 132 : menu ? 94 : 38)} style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: outline }} />}
        {follow && <SkeletonBlock sweepOffset={offset + right - 82} style={{ width: 82, height: 32, borderRadius: 16, borderWidth: 1.5, borderColor: outline }} />}
        {menu && <View style={{ width: 44, alignItems: "center" }}><SkeletonBlock sweepOffset={offset + right - 30} style={{ width: 18, height: 5, borderRadius: 3 }} /></View>}
      </View>;
    })}
  </LoadingGroup>;
}

/** Top Characters rows: rank, portrait, name, show and the favourite count. */
export function CharacterRowsSkeleton({ rows = 6 }: { rows?: number }) {
  const { c } = useUI();
  return <LoadingGroup label="Loading top characters">
    {Array.from({ length: rows }, (_, row) => <View key={row} style={{ flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 10, borderBottomWidth: 1, borderColor: c.border }}>
      <SkeletonBlock style={{ width: 23, height: 12, borderRadius: 6 }} />
      <SkeletonBlock style={{ width: 52, height: 73, borderRadius: 6 }} />
      <View style={{ flex: 1, gap: 7 }}>
        <SkeletonBlock style={{ width: row % 2 ? "52%" : "66%", height: 13, borderRadius: 6 }} />
        <SkeletonBlock style={{ width: "34%", height: 9, borderRadius: 4 }} />
        <SkeletonBlock style={{ width: "58%", height: 9, borderRadius: 4 }} />
      </View>
      <View style={{ width: 52, alignItems: "center", gap: 6 }}>
        <SkeletonBlock style={{ width: 22, height: 20, borderRadius: 10 }} />
        <SkeletonBlock style={{ width: 40, height: 9, borderRadius: 4 }} />
      </View>
    </View>)}
  </LoadingGroup>;
}

export function ScheduleSkeleton() {
  const { c } = useUI();
  return <LoadingGroup label="Loading episode schedule" style={{ flexDirection: "row", gap: 8 }}>
    {[0, 1, 2, 3].map((item) => <View key={item} style={{ width: 82, alignItems: "center", gap: 5 }}>
      <View style={{ width: 74, height: 74, borderRadius: 37, borderWidth: 2, borderColor: c.border, alignItems: "center", justifyContent: "center" }}><SkeletonBlock style={{ width: 64, height: 64, borderRadius: 32 }} /></View>
      <SkeletonBlock style={{ width: item === 3 ? 52 : 68, height: 10, borderRadius: 5 }} />
      <SkeletonBlock style={{ width: 36, height: 9, borderRadius: 5 }} />
    </View>)}
  </LoadingGroup>;
}

export function TrackerSkeleton() {
  const { c } = useUI();
  return <LoadingGroup label="Loading your tracker" style={{ borderRadius: 16, overflow: "hidden", backgroundColor: c.surface }}>
    {[0, 1, 2].map((item) => <View key={item} style={{ flexDirection: "row", alignItems: "center", gap: 11, paddingLeft: 10, paddingVertical: 8 }}>
      <SkeletonBlock style={{ width: 36, height: 51, borderRadius: 6 }} />
      <View style={{ flex: 1, gap: 8 }}>
        <SkeletonBlock style={{ width: item ? "64%" : "78%", height: 13, borderRadius: 7 }} />
        <SkeletonBlock style={{ width: "86%", height: 6, borderRadius: 3 }} />
      </View>
      <View style={{ width: 52, alignItems: "center", justifyContent: "center" }}><SkeletonBlock style={{ width: 22, height: 22, borderRadius: 11 }} /></View>
    </View>)}
  </LoadingGroup>;
}

export function RecommendationSkeleton() {
  const { c } = useUI();
  return <LoadingGroup label="Loading recommendations" style={{ gap: 12 }}>
    {[0, 1].map((item) => <View key={item} style={{ width: "100%", padding: 11, borderRadius: 16, backgroundColor: c.surface, gap: 11 }}>
      <View style={{ flexDirection: "row", gap: 11, minHeight: 124 }}>
        <SkeletonBlock style={{ width: 86, height: 124, borderRadius: 8 }} />
        <View style={{ flex: 1, gap: 8, paddingTop: 3 }}>
          <SkeletonBlock style={{ width: item ? "42%" : "50%", height: 10, borderRadius: 5 }} />
          <SkeletonBlock style={{ width: "84%", height: 15, borderRadius: 7 }} />
          <SkeletonBlock style={{ width: "95%", height: 10, borderRadius: 5 }} />
          <SkeletonBlock style={{ width: "70%", height: 10, borderRadius: 5 }} />
          <SkeletonBlock style={{ width: "88%", height: 10, borderRadius: 5 }} />
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 5, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 9 }}>
        {[0, 1, 2].map((button) => <SkeletonBlock key={button} style={{ flex: 1, height: 39, borderRadius: 8 }} />)}
      </View>
    </View>)}
  </LoadingGroup>;
}

export function SeasonalSkeleton() {
  return <LoadingGroup label="Loading seasonal anime" style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 16 }}>
    {[0, 1, 2, 3].map((item) => <View key={item} style={{ width: "48%", gap: 7 }}>
      <SkeletonBlock style={{ width: "100%", aspectRatio: 0.72, borderRadius: 12 }} />
      <SkeletonBlock style={{ width: item % 2 ? "78%" : "90%", height: 12, borderRadius: 6 }} />
      <SkeletonBlock style={{ width: "48%", height: 10, borderRadius: 5 }} />
    </View>)}
  </LoadingGroup>;
}

export function AroundSkeleton() {
  const { c } = useUI();
  return <LoadingGroup label="Loading new activity" style={{ gap: 8 }}>
    {[0, 1].map((item) => <View key={item} style={{ minHeight: 68, borderRadius: 12, backgroundColor: c.surface, flexDirection: "row", alignItems: "center", gap: 10, padding: 9 }}>
      <SkeletonBlock style={{ width: 40, height: 52, borderRadius: 6 }} />
      <View style={{ flex: 1, gap: 6 }}>
        <SkeletonBlock style={{ width: "44%", height: 9, borderRadius: 5 }} />
        <SkeletonBlock style={{ width: item ? "72%" : "88%", height: 12, borderRadius: 6 }} />
        <SkeletonBlock style={{ width: "56%", height: 9, borderRadius: 5 }} />
      </View>
      <SkeletonBlock style={{ width: 14, height: 14, borderRadius: 7 }} />
    </View>)}
  </LoadingGroup>;
}
