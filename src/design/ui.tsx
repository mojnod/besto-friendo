import { useImperativeHandle, useRef, useState, type PropsWithChildren, type Ref } from "react";
import { haptic } from "./haptics";
import { CoverImage } from "../components/cover-image";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Octicons from "@expo/vector-icons/Octicons";
import { Image } from "expo-image";
import { ICON_ASSETS, ICON_GLYPHS, ICON_ROTATIONS, isAssetIcon, isBrandIcon, type IconName } from "./icon-map";
import { router, type Href } from "expo-router";
import { useTheme, type ThemeColors } from "./theme";
import { type Anime } from "../data/anime";
import { Entrance, usePressMotion } from "./motion";
import { useChromeScroll, useRegisterScrollToTop, useScrollChromeActions } from "./scroll-chrome";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Reanimated from "react-native-reanimated";

export type { IconName } from "./icon-map";
export function Icon({
  name,
  size = 22,
  color,
  style,
}: {
  name: IconName;
  size?: number;
  color?: import("react-native").ColorValue;
  style?: StyleProp<TextStyle>;
}) {
  const { c } = useUI();
  const tint = color ?? c.icon ?? c.text;
  if (isBrandIcon(name)) return <Ionicons name={name} size={size} color={tint} style={style} />;
  if (isAssetIcon(name)) return <View pointerEvents="none" style={[{ width: size, height: size }, style as StyleProp<ViewStyle>]}>
    <Image source={ICON_ASSETS[name]} accessible={false} contentFit="contain" transition={0} style={{ width: size, height: size, tintColor: tint }} />
  </View>;
  const rotation = ICON_ROTATIONS[name];
  return <Octicons name={ICON_GLYPHS[name]} size={size} color={tint} style={rotation ? [style, { transform: [{ rotate: rotation }] }] : style} />;
}
export function Page({ children, headerOffset = 70, scrollRef, onScrollPosition }: PropsWithChildren<{ headerOffset?: number; scrollRef?: Ref<ScrollView>; onScrollPosition?: (offset: number) => void }>) {
  const { s } = useUI();
  const chrome = useScrollChromeActions();
  const onScroll = useChromeScroll(onScrollPosition);
  const insets = useSafeAreaInsets();
  const pageScrollRef = useRef<ScrollView>(null);
  useImperativeHandle(scrollRef, () => pageScrollRef.current!, []);
  useRegisterScrollToTop((animated) => pageScrollRef.current?.scrollTo({ y: 0, animated }));
  return (
    <Reanimated.ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}
      ref={pageScrollRef}
      style={s.page}
      contentContainerStyle={[s.pageContent, chrome && { paddingTop: insets.top + headerOffset, paddingBottom: 118 + insets.bottom }]}
      onScroll={onScroll}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
    >
      <Entrance style={{ gap: 20 }}>{children}</Entrance>
    </Reanimated.ScrollView>
  );
}
export function Heading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
}) {
  const { s } = useUI();
  return (
    <View style={{ gap: 8 }}>
      {eyebrow && <Text style={s.eyebrow}>{eyebrow}</Text>}
      <Text accessibilityRole="header" style={s.title}>
        {title}
      </Text>
      {subtitle && <Text style={s.body}>{subtitle}</Text>}
    </View>
  );
}
export function Section({
  title,
  action,
  href,
  quiet = false,
  compact = false,
  singleLine = false,
}: {
  title: string;
  action?: string;
  href?: Href;
  /** A low-key action (gray, no arrow), for editing what the section shows rather than opening more of it. */
  quiet?: boolean;
  /** A smaller title, for pages that stack many short sections (the profile overview). */
  compact?: boolean;
  singleLine?: boolean;
}) {
  const { c, s } = useUI();
  return (
    <View style={s.section}>
      <Text accessibilityRole="header" numberOfLines={singleLine ? 1 : undefined} adjustsFontSizeToFit={singleLine} style={compact ? [s.sectionTitle, s.compactSectionTitle] : s.sectionTitle}>
        {title}
      </Text>
      {href && (
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push(href)}
          style={s.textButton}
        >
          <Text style={quiet ? [s.link, { color: c.muted }] : s.link}>{action || "See All"}</Text>
          {!quiet && <Icon name="arrow-forward" size={16} color={c.accent} />}
        </Pressable>
      )}
    </View>
  );
}
export function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  icon,
  compact = false,
  glass = false,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  icon?: IconName;
  compact?: boolean;
  /** Over a Besto wash: a white pill (or, with `secondary`, frosted glass) instead of the theme's accent fill, so the
   *  button sits with the light behind it rather than fighting its colours. */
  glass?: boolean;
}) {
  const { c, s } = useUI();
  const { scale, onPressIn, onPressOut } = usePressMotion();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => { haptic("tap"); onPress(); }}
        hitSlop={compact ? 4 : undefined}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={({ pressed }) => [
          s.button,
          secondary && s.secondary,
          !secondary && !disabled && c.accentPressed && pressed && { backgroundColor: c.accentPressed },
          compact && { minHeight: 36, paddingVertical: 0, paddingHorizontal: 12, borderRadius: 18 },
          glass && (secondary
            ? { backgroundColor: "rgba(255,255,255,0.08)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" }
            : { backgroundColor: "#FFFFFF" }),
          { opacity: disabled ? 0.5 : pressed && !c.accentPressed ? 0.85 : 1 },
        ]}
      >
        {icon && (
          <Icon
            name={icon}
            color={glass ? secondary ? "#FFFFFF" : "#0B0B0D" : secondary ? c.text : c.accentText}
            size={compact ? 16 : 18}
          />
        )}
        <Text style={[s.buttonText, compact && { fontSize: 13 }, secondary && { color: c.text }, glass && { color: secondary ? "#FFFFFF" : "#0B0B0D" }]}>
          {title}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** For actions next to content, with a smaller visible surface inside the touch target. */
export function InlineButton({ title, onPress, accessibilityLabel, disabled = false, primary = false }: {
  title: string;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  primary?: boolean;
}) {
  const { c, s } = useUI();
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({ minWidth: 48, minHeight: 48, maxWidth: "100%", flexShrink: 1, alignItems: "center", justifyContent: "center", opacity: disabled || pressed ? 0.6 : 1 })}>
    <View style={{ minHeight: 32, justifyContent: "center", paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8, backgroundColor: primary ? c.accentFill ?? (c.accentFill ?? c.accent) : c.accentSoft }}>
      <Text style={[s.link, { color: primary ? c.accentText : c.accent, fontWeight: "700" }]}>{title}</Text>
    </View>
  </Pressable>;
}

/**
 * A card that sits above the page: the surface fill plus, on palettes that set one, a faint outline whose top edge is a
 * little brighter, the way light catches a raised edge. Dark screens read flat without it.
 */
export function raised(c: ThemeColors) {
  return c.edge
    ? { backgroundColor: c.glass ?? c.surface, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: c.edge, borderTopColor: c.edgeTop ?? c.edge }
    : { backgroundColor: c.surface };
}

export function Card({
  children,
  color,
}: PropsWithChildren<{ color?: string }>) {
  const { s } = useUI();
  const { c } = useUI();
  return (
    <View style={[s.card, color ? { backgroundColor: color } : raised(c)]}>
      {children}
    </View>
  );
}
export function Feature({
  title,
  subtitle,
  icon,
  href,
  color,
}: {
  title: string;
  subtitle: string;
  icon: IconName;
  href: Href;
  color?: string;
}) {
  const { c, s } = useUI();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(href)}
      style={({ pressed }) => [
        s.feature,
        color ? { borderLeftColor: color, borderLeftWidth: 3 } : null,
        { opacity: pressed ? 0.55 : 1 },
      ]}
    >
      <Icon name={icon} color={c.accent} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={s.cardTitle}>{title}</Text>
        <Text style={s.small}>{subtitle}</Text>
      </View>
      <Icon name="chevron-forward" size={18} />
    </Pressable>
  );
}
export const LARGE_POSTER_LAYOUT = { width: 116, height: 166 };

export function Poster({
  anime,
  large = false,
  compact = false,
}: {
  anime: Anime;
  large?: boolean;
  compact?: boolean;
}) {
  const { c, s } = useUI();
  const [failedCover, setFailedCover] = useState<string | null>(null);
  return (
    <View
      accessibilityLabel={`${anime.title} cover`}
      style={[
        s.poster,
        { backgroundColor: c.surface },
        compact && { width: 48, height: 66 },
        large && (anime.cover ? LARGE_POSTER_LAYOUT : { ...LARGE_POSTER_LAYOUT, height: 158 }),
      ]}
    >
      {(!anime.cover || failedCover === anime.cover) && <><View style={s.posterRing} />
      <Text style={[s.posterLetter, compact && { fontSize: 24 }, large && { fontSize: 70 }]}>
        {anime.motif}
      </Text>
      {!compact && <Text style={s.posterCaption}>COVER UNAVAILABLE</Text>}</>}
      {anime.cover && <CoverImage uri={anime.cover} width={large ? LARGE_POSTER_LAYOUT.width : compact ? 48 : 90} accessibilityLabel={`${anime.title} cover`} onError={() => setFailedCover(anime.cover ?? null)} onLoad={() => setFailedCover(null)} style={[StyleSheet.absoluteFill, { opacity: failedCover === anime.cover ? 0 : 1 }]} />}
    </View>
  );
}
export function AnimeRow({
  anime,
  position,
}: {
  anime: Anime;
  position?: number;
}) {
  const { s } = useUI();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open ${anime.title}`}
      onPress={() => router.push(`/anime/${anime.id}`)}
      style={s.animeRow}
    >
      {position != null && (
        <Text style={s.position}>{String(position).padStart(2, "0")}</Text>
      )}
      <Poster anime={anime} />
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={s.cardTitle}>{anime.title}</Text>
        <Text style={s.small}>{anime.subtitle}</Text>
        <Text style={s.meta}>
          {anime.episodes} episodes · {anime.community.toFixed(1)} community
        </Text>
      </View>
      <Icon name="chevron-forward" size={18} />
    </Pressable>
  );
}
const createStyles = (c: ThemeColors) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: c.background },
    pageContent: {
      padding: 20,
      gap: 20,
      paddingBottom: 96,
      maxWidth: 620,
      width: "100%",
      alignSelf: "center",
    },
    eyebrow: {
      color: c.accent,
      fontSize: 11,
      fontWeight: "700",
      letterSpacing: 2,
    },
    title: {
      color: c.text,
      fontSize: 28,
      fontWeight: "700",
      letterSpacing: -0.6,
      lineHeight: 34,
    },
    body: { color: c.muted, fontSize: 15, lineHeight: 23 },
    small: { color: c.muted, fontSize: 13, lineHeight: 19 },
    meta: { color: c.accent, fontSize: 11, fontWeight: "600", lineHeight: 17 },
    section: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    sectionTitle: {
      fontSize: 19,
      color: c.text,
      fontWeight: "700",
      flexShrink: 1,
      letterSpacing: -0.4,
    },
    compactSectionTitle: { fontSize: 16, letterSpacing: -0.2 },
    textButton: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    link: { color: c.link ?? c.accent, fontSize: 13, fontWeight: "600" },
    button: {
      minHeight: 48,
      borderRadius: 14,
      backgroundColor: c.accentFill ?? c.accent,
      paddingVertical: 13,
      paddingHorizontal: 18,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      gap: 8,
    },
    secondary: { backgroundColor: c.accentSoft },
    buttonText: { color: c.accentText, fontSize: 14, fontWeight: "700" },
    card: { padding: 16, borderRadius: 18, gap: 16 },
    cardTitle: {
      fontSize: 16,
      color: c.text,
      fontWeight: "700",
      lineHeight: 22,
    },
    feature: {
      minHeight: 68,
      paddingVertical: 12,
      paddingHorizontal: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    animeRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      paddingVertical: 12,
    },
    poster: {
      width: 62,
      height: 86,
      borderRadius: 10,
      overflow: "hidden",
      justifyContent: "center",
      alignItems: "center",
    },
    posterRing: {
      width: 130,
      height: 130,
      borderRadius: 70,
      borderWidth: 1,
      borderColor: "#FFFFFF88",
      position: "absolute",
      left: 15,
      top: 25,
    },
    posterLetter: { fontSize: 42, fontWeight: "300", color: "#263B3ACC" },
    posterCaption: {
      position: "absolute",
      bottom: 8,
      fontSize: 5,
      letterSpacing: 1.5,
      color: "#263B3A",
    },
    position: { width: 26, color: c.muted, fontWeight: "600", fontSize: 15 },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    divider: { height: 1, backgroundColor: c.border },
  });

const stylesCache = new WeakMap<ThemeColors, ReturnType<typeof createStyles>>();

function stylesFor(colors: ThemeColors) {
  let cached = stylesCache.get(colors);
  if (!cached) {
    cached = createStyles(colors);
    stylesCache.set(colors, cached);
  }
  return cached;
}

export function useUI() {
  const theme = useTheme();
  return { c: theme.colors, s: stylesFor(theme.colors) };
}
