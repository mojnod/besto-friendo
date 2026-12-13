import { useStrings } from "../data/languages";
import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, Image, Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMotionReady, useReducedMotion } from "../design/motion";
import { CoverImage } from "./cover-image";

/**
 * The welcome screen. The wordmark fades in first, on its own over the dark, then the tagline and the two
 * buttons follow at once: they never wait for pictures. The slowly drifting wall of posters fades in
 * behind them once a few have loaded (or a moment has passed on a slow connection). Posters are grey
 * tiles until their picture arrives. It is dark in every theme.
 */
const BACKGROUND = "#0B0B0D";
/** The brand's Akira Red, behind white text (5.9:1). */
const ACCENT = "#C8102E";
const ACCENT_TEXT = "#FFFFFF";
const PLACEHOLDER = "#1F2026";
const POSTER_W = 84;
const POSTER_H = 118;
const GAP = 8;
const COLUMNS = 6;
const PER_COLUMN = 8;
const COLUMN_MS = [78000, 66000, 90000, 72000, 84000, 68000] as const;
const COLUMN_SHIFT = [0, -52, 30, -24, 44, -40] as const;
const LOGO_H = 190;
const REVEAL_AFTER_LOADED = 5;
const REVEAL_TIMEOUT_MS = 2600;
const native = Platform.OS !== "web";

/** Set once the welcome has been shown, so coming back to it from the story does not fade everything in again. */
let welcomeShown = false;

export type WelcomeShow = { id: number; title: string; cover?: string };

function Tile({ show, onLoad }: { show?: WelcomeShow; onLoad: () => void }) {
  return <View style={{ width: POSTER_W, height: POSTER_H, borderRadius: 10, overflow: "hidden", backgroundColor: PLACEHOLDER }}>
    {show?.cover ? <CoverImage uri={show.cover} width={POSTER_W} transition={400} onLoad={onLoad} style={{ width: POSTER_W, height: POSTER_H }} /> : null}
  </View>;
}

function Column({ shows, column, live, onLoad }: { shows: WelcomeShow[]; column: number; live: boolean; onLoad: () => void }) {
  const loopHeight = PER_COLUMN * (POSTER_H + GAP);
  const [y] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!live) return;
    y.setValue(0);
    const loop = Animated.loop(Animated.timing(y, { toValue: 1, duration: COLUMN_MS[column], easing: Easing.linear, useNativeDriver: native, isInteraction: false }));
    loop.start();
    return () => loop.stop();
  }, [live, y, column]);
  const items = useMemo(() => Array.from({ length: PER_COLUMN }, (_, index) => shows.length ? shows[(index * 5 + column * 3) % shows.length] : undefined), [shows, column]);
  const reverse = column % 2 === 1;
  return <Animated.View style={{ gap: GAP, marginTop: COLUMN_SHIFT[column], transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: reverse ? [-loopHeight, 0] : [0, -loopHeight] }) }] }}>
    {[0, 1].flatMap((copy) => items.map((show, index) => <Tile key={`${copy}-${index}`} show={show} onLoad={onLoad} />))}
  </Animated.View>;
}

export function OnboardingWelcome({ shows, onStart, onLogin }: { shows: WelcomeShow[]; onStart: () => void; onLogin: () => void }) {
  const t = useStrings();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const motionReady = useMotionReady();
  // `reduced` starts true until the phone's setting has been read, so nothing is decided until `motionReady`.
  const [already] = useState(() => welcomeShown);
  const [logoFade] = useState(() => new Animated.Value(already ? 1 : 0));
  const [uiFade] = useState(() => new Animated.Value(already ? 1 : 0));
  const [wallFade] = useState(() => new Animated.Value(already ? 1 : 0));
  const [loaded, setLoaded] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const revealed = loaded >= REVEAL_AFTER_LOADED || timedOut;
  const animateIn = motionReady && !reduced && !already;

  useEffect(() => {
    if (!motionReady) return;
    welcomeShown = true;
    if (already) return;
    if (reduced) { logoFade.setValue(1); uiFade.setValue(1); wallFade.setValue(1); return; }
    // The logo, then (shortly after it starts) the tagline and buttons.
    const animation = Animated.parallel([
      Animated.timing(logoFade, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: native, isInteraction: false }),
      Animated.sequence([Animated.delay(450), Animated.timing(uiFade, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: native, isInteraction: false })]),
    ]);
    animation.start();
    const timer = setTimeout(() => setTimedOut(true), REVEAL_TIMEOUT_MS);
    return () => { animation.stop(); clearTimeout(timer); };
  }, [motionReady, reduced, already, logoFade, uiFade, wallFade]);
  useEffect(() => {
    if (!animateIn || !revealed) return;
    Animated.timing(wallFade, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: native, isInteraction: false }).start();
  }, [animateIn, revealed, wallFade]);

  const wallWidth = POSTER_W * COLUMNS + GAP * (COLUMNS - 1);
  const logoTop = height * 0.4 - LOGO_H / 2;
  const columns = useMemo(() => Array.from({ length: COLUMNS }, (_, index) => index), []);
  const noteLoad = useMemo(() => () => setLoaded((count) => count + 1), []);
  return <View style={{ flex: 1, backgroundColor: BACKGROUND, overflow: "hidden" }}>
    <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, opacity: wallFade }}>
      <View style={{ position: "absolute", left: (width - wallWidth) / 2, top: -260, bottom: -260, width: wallWidth, flexDirection: "row", gap: GAP, transform: [{ rotate: "-9deg" }, { scale: 1.06 }] }}>
        {columns.map((column) => <Column key={column} shows={shows} column={column} live={motionReady && !reduced} onLoad={noteLoad} />)}
      </View>
      <LinearGradient colors={["#0B0B0D66", "#0B0B0D99", "#0B0B0DE0", "#0B0B0DE8", "#0B0B0DF5"]} locations={[0, 0.22, 0.4, 0.62, 1]} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }} />
    </Animated.View>


    <Animated.View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: logoTop, alignItems: "center", opacity: logoFade }}>
      <Image source={require("../../assets/brand/splash-mark.png")} accessible={false} style={{ width: 88, height: 88, marginBottom: 10 }} />
      {/* The brand wordmark, stacked: "besto" over "friendo" (assets/brand/wordmark-stacked.png, 900 × 462). */}
      <Image source={require("../../assets/brand/wordmark-stacked.png")} accessibilityRole="header" accessibilityLabel="Besto Friendo" style={{ width: 176, height: 90 }} />
      <View style={{ width: 54, height: 7, marginTop: 6, backgroundColor: ACCENT, transform: [{ skewX: "-24deg" }] }} />
    </Animated.View>

    <Animated.View style={{ position: "absolute", left: 0, right: 0, top: logoTop + LOGO_H + 22, alignItems: "center", paddingHorizontal: 32, opacity: uiFade }}>
      <Text style={{ color: "#FFFFFFD9", fontSize: 18, lineHeight: 24, fontWeight: "700", letterSpacing: 0.2, textAlign: "center" }}>{t("Anime • Fandom • Friends")}</Text>
    </Animated.View>

    <Animated.View style={{ position: "absolute", left: 0, right: 0, bottom: Math.max(28, insets.bottom + 16), alignItems: "center", gap: 10, paddingHorizontal: 32, opacity: uiFade }}>
      <Pressable accessibilityRole="button" onPress={onStart} style={({ pressed }) => ({ width: "100%", maxWidth: 320, height: 46, borderRadius: 23, backgroundColor: ACCENT, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.85 : 1 })}><Text style={{ color: ACCENT_TEXT, fontSize: 15, fontWeight: "800" }}>{t("Get Started")}</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={onLogin} style={({ pressed }) => ({ width: "100%", maxWidth: 320, height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: "#FFFFFF55", alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}><Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "800" }}>{t("I Already Use AniList")}</Text></Pressable>
    </Animated.View>
  </View>;
}
