import { Tabs } from "expo-router/js-tabs";
import { Keyboard, StyleSheet, View } from "react-native";
import Reanimated, { useAnimatedStyle } from "react-native-reanimated";
import { router, useFocusEffect } from "expo-router";
import { Image } from "expo-image";
import { useCallback, useEffect, useMemo, useState, type ComponentProps } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Header } from "../../components/header";
import { MAIN_TAB_BAR_HEIGHT, MainTabBar, destinations } from "../../components/main-tab-bar";
import { BackToTop } from "../../components/scroll-floating";
import { runSettledTasks } from "../../design/idle";
import { Icon, useUI } from "../../design/ui";
import { ChromeBackdrop, ChromeBlurProvider } from "../../design/chrome-blur";
import { ScrollChromeProvider, useScrollChromeActions, useScrollChromeState } from "../../design/scroll-chrome";
import { auth } from "../../data/auth";
import { subscribePersonaUnlocked } from "../../data/persona-progress";

/** Tab routes only; see the prefetch effect below. */
const PREFETCHED_TABS = ["/community", "/library", "/lookup", "/profile"] as const;

export default function TabLayout() {
  const { bottom } = useSafeAreaInsets();
  return <ScrollChromeProvider navigationHeight={MAIN_TAB_BAR_HEIGHT + bottom}><ChromeBlurProvider><TabLayoutInner /></ChromeBlurProvider></ScrollChromeProvider>;
}
function TabLayoutInner() {
  const { c } = useUI();
  const insets = useSafeAreaInsets();
  // The tab screens are built in the background once the app has settled, so tapping Socials, Library,
  // Search or Profile shows a screen that already exists instead of building it on the tap. Only tabs:
  // a prefetched screen on the root stack (Search, Notifications, Messages, Settings) stays mounted
  // underneath, and opening it with other params, like Library's add button opening Search in library
  // mode, could leave that copy drawn through the new one.
  // Each one waits for the app to settle first (runWhenSettled): built 300 ms in, alongside the startup reads, they
  // roughly doubled the time taps went unanswered after launch (measured on a release build: about 2.0 s of the JS
  // thread blocked, against 1.1 s without them).
  useEffect(() => runSettledTasks(PREFETCHED_TABS.map((href) => () => {
      try { router.prefetch(href); } catch { /* A screen that cannot be prefetched is built on the tap, as before. */ }
  })), []);
  // The rating that unlocks the Besto Type, from any screen, opens its reveal (persona-progress). A reveal
  // earned during onboarding, before these tabs existed, arrives as soon as they do.
  useEffect(() => subscribePersonaUnlocked(() => router.push("/besto-type-reveal" as never)), []);
  // Stable between renders, so nothing here rebuilds the navigator's options except a theme or inset change.
  const screenOptions = useMemo(() => ({
    animation: "none" as const,
    header: () => <Header />,
    sceneStyle: { backgroundColor: c.background },
    tabBarActiveTintColor: c.navigationSelected ?? c.accent,
    tabBarInactiveTintColor: c.navigationIcon ?? c.text,
    tabBarStyle: {
      position: "absolute" as const,
      left: 0,
      right: 0,
      bottom: 0,
      height: MAIN_TAB_BAR_HEIGHT + insets.bottom,
      paddingTop: 0,
      paddingBottom: insets.bottom,
      backgroundColor: "transparent",
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
      elevation: 0,
    },
    tabBarBackground: () => <View style={[StyleSheet.absoluteFill, { backgroundColor: c.navigationBackground ?? c.background }]} />,
    tabBarShowLabel: false,
    tabBarItemStyle: { height: MAIN_TAB_BAR_HEIGHT, margin: 0, padding: 0, alignItems: "center" as const, justifyContent: "center" as const },
    tabBarIconStyle: { margin: 0, padding: 0 },
  }), [c, insets.bottom]);
  return <View style={{ flex: 1 }}>
    <Tabs
      safeAreaInsets={{ bottom: 0 }}
      tabBar={renderTabBar}
      screenOptions={screenOptions}
    >
      {destinations.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            header: () => <Header variant={tab.name === "community" ? "community" : tab.name === "index" ? "home" : "default"} />,
            headerShown: tab.name !== "lookup" && tab.name !== "library" && tab.name !== "profile",
            headerTransparent: true,
            tabBarAccessibilityLabel: tab.title,
            tabBarIcon: ({ focused }) => (
              <View style={{ opacity: focused ? 1 : 0.82 }}><Icon name={focused ? tab.active : tab.icon} color={focused ? c.navigationSelected ?? c.accent : c.navigationIcon ?? c.text} size={24} /></View>
            ),
          }}
        />
      ))}
      <Tabs.Screen name="rank" options={{ href: null }} />
      <Tabs.Screen name="discover" options={{ href: null }} />
      <Tabs.Screen name="log" options={{ href: null }} />
    </Tabs>
  </View>;
}

type TabBarProps = { state: { index: number; routes: { name: string }[] }; navigation: { getState: () => { index: number; routes: { name: string }[] }; navigate: (name: string) => void } };
const renderTabBar = (props: TabBarProps) => <TabBar {...props} />;

/**
 * The navbar and its back-to-top button. The keyboard and the profile picture are state here, not in the layout, so the
 * keyboard opening in Search or the picture arriving redraws this bar alone instead of the whole tab navigator.
 */
function TabBar({ state, navigation }: TabBarProps) {
  const chrome = useScrollChromeActions();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    void (async () => {
      const { data: { session } } = await auth.getSession();
      if (!active) return;
      if (!session) {
        setAvatarUrl(null);
        return;
      }
      // The AniList viewer carries the avatar, so the navbar picture needs no request of its own.
      const url = session.viewer.avatar;
      setAvatarUrl(url);
      if (url) void Image.prefetch(url).catch(() => undefined);
    })().catch(() => { if (active) setAvatarUrl(null); });
    return () => { active = false; };
  }, []));
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const selected = state.routes[state.index]?.name;
  // Hidden, not removed, while the keyboard is up: removing it meant building the bar and loading its ten icons
  // again each time the keyboard closed, so they could show up late.
  // It fills the tabs area and passes touches through, so the bar keeps the same place and stays tappable (Android
  // sends no touches to a child drawn outside its parent's bounds).
  return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, keyboardVisible && { display: "none" }]}>
    {!["library", "community"].includes(selected) && <BackToTop />}
    <NavigationBar selected={selected} avatarUrl={avatarUrl} onAvatarError={() => setAvatarUrl(null)} onNavigate={(name) => {
      // A second tap can arrive before the first destination renders. Read the
      // navigator's current state so it is not mistaken for an old tab reselect.
      const current = navigation.getState();
      if (current.routes[current.index]?.name === name) chrome?.scrollToTop();
      else navigation.navigate(name);
    }} />
  </View>;
}

/** Visibility changes update this small overlay, without rebuilding the tab navigator or its pages. */
function NavigationBar(props: ComponentProps<typeof MainTabBar>) {
  const { c } = useUI();
  const chrome = useScrollChromeState();
  const progress = chrome?.navigationProgress;
  const hidden = chrome?.navigationHidden;
  const insets = useSafeAreaInsets();
  const fade = useAnimatedStyle(() => ({ opacity: 1 - (progress?.value ?? 0) }), [progress]);
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateY: (progress?.value ?? 0) * (MAIN_TAB_BAR_HEIGHT + insets.bottom) }],
  }), [progress, insets.bottom]);
  return <Reanimated.View pointerEvents={hidden ? "none" : "box-none"} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? "no-hide-descendants" : "auto"} style={[{ position: "absolute", left: 0, right: 0, bottom: 0, height: MAIN_TAB_BAR_HEIGHT + insets.bottom, overflow: "hidden" }, fade]}>
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: insets.bottom }}><ChromeBackdrop /></View>
    {/* Glass: the page shows through blurred (design/chrome-blur). */}
    <Reanimated.View style={[{ height: MAIN_TAB_BAR_HEIGHT + insets.bottom, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.08)" }, slide]}>
      <ChromeBackdrop />
      <MainTabBar {...props} />
    </Reanimated.View>
  </Reanimated.View>;
}
