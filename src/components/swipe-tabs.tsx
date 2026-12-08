import type { ReactNode } from "react";
import { haptic } from "../design/haptics";
import { Pressable, useWindowDimensions, View } from "react-native";
import { GestureDetector, type GestureType } from "react-native-gesture-handler";
import Reanimated from "react-native-reanimated";
import { useMountedPages } from "../design/lazy-pages";
import { useUI } from "../design/ui";
import { TabLabel } from "./app-ui";
import { CHROME_TAB_BAR_HEIGHT, ChromePageViewport, ChromeTabBar } from "../design/scroll-chrome";
import { useChromeGlass } from "../design/chrome-blur";
import { useSwipeTabMotion } from "../design/swipe-tab-motion";

/**
 * Tabs with swipeable pages that move like Home: the pages follow your finger, the
 * underline stretches from the current tab toward the next one, and a tap or swipe
 * settles in 100 to 180 ms depending on distance. A page mounts when it is shown (or, once
 * the UI is idle, when it is next to the shown one) and then stays mounted, so switching
 * back keeps its scroll position and loaded content.
 */
export function SwipeTabs<T extends string>({ tabs, labels, value, onChange, renderPage, fullHideNavigation = false }: {
  tabs: readonly T[];
  labels?: Partial<Record<T, string>>;
  value: T;
  onChange: (value: T) => void;
  fullHideNavigation?: boolean;
  /** `swipe` lets a page's own horizontal scrollers take priority over the page swipe. */
  renderPage: (tab: T, swipe: GestureType, active: boolean) => ReactNode;
}) {
  const { c } = useUI();
  const glass = useChromeGlass() && fullHideNavigation;
  const { width } = useWindowDimensions();
  const index = tabs.indexOf(value);
  const count = tabs.length;
  const mounted = useMountedPages(index, count);
  const { swipe, moveTo, tabWidth, pageStyle, indicatorStyle } = useSwipeTabMotion(index, count, width, next => onChange(tabs[next]));

  const pages = <GestureDetector gesture={swipe}><View style={{ flex: 1, marginTop: fullHideNavigation ? 0 : -CHROME_TAB_BAR_HEIGHT, overflow: "hidden", zIndex: 0, elevation: 0 }}>
    <Reanimated.View collapsable={false} style={[{ flex: 1, width: width * count, flexDirection: "row", transform: [{ translateX: -index * width }] }, pageStyle]}>
      {tabs.map((tab, tabIndex) => {
        const active = tab === value;
        return <View key={tab} accessibilityElementsHidden={!active} importantForAccessibility={active ? "auto" : "no-hide-descendants"} style={{ width, flexGrow: 0, overflow: "hidden" }}>
          {mounted[tabIndex] ? renderPage(tab, swipe, active) : null}
        </View>;
      })}
    </Reanimated.View>
  </View></GestureDetector>;

  return <View style={{ flex: 1, overflow: "visible" }}>
    <ChromeTabBar fullHide={fullHideNavigation}><View accessibilityRole="tablist" style={{ flexDirection: "row", minHeight: CHROME_TAB_BAR_HEIGHT, borderBottomWidth: 1, borderBottomColor: glass ? "rgba(255,255,255,0.08)" : c.border, backgroundColor: glass ? "transparent" : c.background }}>
      {tabs.map((tab, tabIndex) => <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} onPress={() => { if (tab !== value) haptic("step"); moveTo(tabIndex); onChange(tab); }} style={{ flex: 1, minHeight: CHROME_TAB_BAR_HEIGHT, alignItems: "center", justifyContent: "center" }}>
        <TabLabel label={labels?.[tab] ?? tab} selected={tab === value} />
      </Pressable>)}
      {/* The fallback catches Android redraws. A completed swipe already occupies this position when it changes. */}
      <Reanimated.View collapsable={false} pointerEvents="none" style={[{ position: "absolute", bottom: -1, left: 0, height: 3, backgroundColor: (c.accentFill ?? c.accent), borderRadius: 3, width: tabWidth, transform: [{ translateX: index * tabWidth }] }, indicatorStyle]} />
    </View></ChromeTabBar>
    {fullHideNavigation ? <ChromePageViewport>{pages}</ChromePageViewport> : pages}
  </View>;
}
