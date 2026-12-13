import { useStrings } from "../data/languages";
import { useCallback } from "react";
import { AppState, StyleSheet, View } from "react-native";
import Reanimated, { useAnimatedStyle } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { useUI } from "../design/ui";
import { CHROME_HEADER_HEIGHT, CHROME_STACK_HEIGHT, useScrollChromeActions, useScrollChromeState } from "../design/scroll-chrome";
import { currentUserId } from "../data/auth";
import { countUnreadNotifications } from "../data/anilist/notifications";
import { setUnreadNotificationCount, subscribeUnreadRecount, unreadCountIsFresh, useUnreadNotificationCount } from "../data/notification-badge";
import { router, useFocusEffect } from "expo-router";

import { HeaderContent, type HeaderVariant } from "./header-content";
import { useChromeGlass } from "../design/chrome-blur";

export function Header({ variant = "default" }: { variant?: Exclude<HeaderVariant, "profile"> }) {
  const { c } = useUI();
  const t = useStrings();
  const unreadNotificationCount = useUnreadNotificationCount();
  const chrome = useScrollChromeState();
  const scrollToTop = useScrollChromeActions()?.scrollToTop;
  const onScrollToTop = useCallback(() => scrollToTop?.(), [scrollToTop]);
  const progress = chrome?.progress;
  const fullHide = variant === "home" || variant === "community";
  const travel = fullHide ? CHROME_STACK_HEIGHT : CHROME_HEADER_HEIGHT;
  const motionStyle = useAnimatedStyle(() => {
    const position = progress?.value ?? 0;
    return { opacity: 1 - position, transform: [{ translateY: -position * travel }] };
  }, [progress, travel]);
  const solid = chrome?.solid;
  // Home and Socials draw their glass behind the page tabs, reaching up behind this header, so it has no fill.
  const glass = useChromeGlass() && fullHide;
  const overBanner = variant === "home";
  // Over a banner the background fades in and out on the UI thread, so scrolling back up
  // never leaves a solid bar across the banner while JS catches up.
  const backgroundStyle = useAnimatedStyle(() => ({ opacity: solid?.value ?? 1 }), [solid]);
  // AniList's unread count, asked for when the bell comes into view (unless recent) and when the app comes back
  // to the front. Opening Notifications clears it.
  useFocusEffect(useCallback(() => {
    let active = true;
    const recount = () => {
      if (!currentUserId()) { setUnreadNotificationCount(0); return; }
      void countUnreadNotifications().then((count) => { if (active) setUnreadNotificationCount(count); }).catch(() => undefined);
    };
    if (!unreadCountIsFresh()) recount();
    const stopRecounts = subscribeUnreadRecount(recount);
    const appState = AppState.addEventListener("change", (state) => { if (state === "active" && !unreadCountIsFresh()) recount(); });
    return () => { active = false; stopRecounts(); appState.remove(); };
  }, []));

  return <View pointerEvents={chrome?.hidden ? "none" : "box-none"} accessibilityElementsHidden={chrome?.hidden} importantForAccessibility={chrome?.hidden ? "no-hide-descendants" : "auto"} style={{ position: "relative", zIndex: 30, elevation: 30, overflow: "hidden" }}>
    <SafeAreaView edges={["top"]} pointerEvents="box-none">
      <Reanimated.View style={[{ backgroundColor: overBanner || glass ? "transparent" : c.background }, motionStyle]}>
        {overBanner && !glass && <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.background }, backgroundStyle]} />}
        <HeaderContent variant={variant} unreadNotificationCount={unreadNotificationCount} onScrollToTop={onScrollToTop} notificationsLabel={unreadNotificationCount ? t("Notifications, {n} unread").replace("{n}", String(unreadNotificationCount)) : t("Notifications")} onNotifications={openNotifications} onMessages={openMessages} messagesLabel={t("Private messages")} />
      </Reanimated.View>
    </SafeAreaView>
  </View>;
}

const openNotifications = () => router.push("/notifications");

const openMessages = () => router.push("/messages");
