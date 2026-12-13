import { memo, useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Icon, useUI } from "../design/ui";
import type { ThemeColors } from "../design/theme";
import { CHROME_HEADER_HEIGHT } from "../design/scroll-chrome";
import { CHROME_ICON_SOURCES } from "../design/chrome-icons";
import { Wordmark } from "./wordmark";

export type HeaderVariant = "default" | "home" | "community" | "profile";

/** The app header's presentation, shared with Theme Studio without its live inbox subscriptions. */
/** Memoised: the header around it re-renders each time it hides or comes back on a scroll. */
export const HeaderContent = memo(function HeaderContent({ variant = "default", immersive = false, unreadNotificationCount = 0, onScrollToTop, notificationsLabel, onNotifications, onMessages, messagesLabel, openProfileShare, onSettings }: {
  variant?: HeaderVariant; immersive?: boolean; unreadNotificationCount?: number;
  onScrollToTop?: () => void; notificationsLabel?: string; onNotifications?: () => void; onMessages?: () => void; messagesLabel?: string;
  openProfileShare?: (() => void) | null; onSettings?: () => void;
}) {
  const { c } = useUI();
  const styles = useMemo(() => createStyles(c), [c]);
  // Over a profile banner the icons are white so they read on any photo, unless the member colored their icons in
  // a custom theme: then their color wins, on a dark disc so it still reads on the photo.
  const customIcon = c.icon && c.icon !== c.text ? c.icon : null;
  const iconColor = immersive ? customIcon ?? "#FFFFFF" : c.icon ?? c.text;
  const logoColor = immersive ? "#FFFFFF" : c.logo ?? c.text;
  const iconDisc = immersive && customIcon ? styles.iconDisc : null;
  return <View pointerEvents={variant === "profile" ? "box-none" : "auto"} style={styles.header}>
        {variant !== "profile" && <Pressable accessibilityRole="button" accessibilityLabel="Scroll to top" onPress={() => onScrollToTop?.()} style={StyleSheet.absoluteFill} />}
        {/* Android caches the SVG drawable with its tint. Remount only the image when its color changes. */}
        {variant !== "profile" && <View pointerEvents="box-none" style={styles.logoWrap}><Pressable accessibilityRole="button" accessibilityLabel="Besto Friendo, scroll to top" onPress={() => onScrollToTop?.()} style={[styles.logoHit, { maxWidth: "100%" }]}><Wordmark color={logoColor} size={17} style={{ maxWidth: "96%" }} /></Pressable></View>}
        {variant !== "profile" && <Pressable accessibilityRole="button" accessibilityLabel={notificationsLabel ?? "Notifications"} hitSlop={8} onPress={() => onNotifications?.()} style={({ pressed }) => [styles.icon, styles.notificationButton, { opacity: pressed ? 0.55 : 1 }]}><View style={styles.iconFrame}><Image key={iconColor} source={CHROME_ICON_SOURCES["notifications-outline"]} tintColor={iconColor} cachePolicy="memory" accessible={false} contentFit="contain" transition={0} style={{ width: 24, height: 24 }} /></View>{unreadNotificationCount > 0 && <View style={styles.messageBadge}><Text style={styles.messageBadgeText}>{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</Text></View>}</Pressable>}
        <View style={styles.rightActions}>
          {onMessages && variant !== "profile" && <Pressable accessibilityRole="button" accessibilityLabel={messagesLabel} onPress={onMessages} style={styles.icon}><Icon name="mail-outline" size={24} color={iconColor} /></Pressable>}
          {variant === "profile" && openProfileShare && <Pressable accessibilityRole="button" accessibilityLabel="Share your profile card" onPress={openProfileShare} style={styles.icon}><View style={iconDisc}><Icon name="share-social-outline" size={23} color={iconColor} /></View></Pressable>}{variant === "profile" && onSettings && <Pressable accessibilityRole="button" accessibilityLabel="Open settings" hitSlop={{ bottom: 4, top: 4 }} onPress={onSettings} style={({ pressed }) => [styles.icon, { opacity: pressed ? 0.55 : 1 }]}><View style={iconDisc ?? styles.iconFrame}><Icon name="settings-outline" size={24} color={iconColor} /></View></Pressable>}</View>
  </View>;
});

const createStyles = (c: ThemeColors) => StyleSheet.create({
  header: { position: "relative", height: CHROME_HEADER_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  iconFrame: { width: 26, height: 26, alignItems: "center", justifyContent: "center" },
  iconDisc: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#00000066" },
  logoWrap: { position: "absolute", left: 0, right: 0, top: 0, height: CHROME_HEADER_HEIGHT, alignItems: "center", justifyContent: "center", zIndex: 1 },
  logoHit: { width: 160, height: CHROME_HEADER_HEIGHT, alignItems: "center", justifyContent: "center" },
  notificationButton: { position: "absolute", left: 8, top: 0, zIndex: 2 },
  rightActions: { position: "absolute", right: 8, top: 0, zIndex: 2, flexDirection: "row" },
  messageBadge: { position: "absolute", right: 3, bottom: 3, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), borderWidth: 1, borderColor: c.background },
  messageBadgeText: { color: c.accentText, fontSize: 9, lineHeight: 12, fontWeight: "900" },
});
