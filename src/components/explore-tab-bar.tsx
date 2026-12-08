import type { ReactNode } from "react";
import { haptic } from "../design/haptics";
import { Pressable, View } from "react-native";
import { useUI } from "../design/ui";
import { CHROME_TAB_BAR_HEIGHT } from "../design/scroll-chrome";
import { useChromeGlass } from "../design/chrome-blur";
import { TabLabel } from "./app-ui";

export const EXPLORE_TABS = ["Today", "Seasonal", "Charts", "Reviews"] as const;
export type ExploreTab = typeof EXPLORE_TABS[number];

/** Home's tabs; the live pager supplies its animated underline. */
export function ExploreTabBar({ value, onPress, indicator }: { value: ExploreTab; onPress: (tab: ExploreTab) => void; indicator?: ReactNode }) {
  const { c } = useUI();
  const glass = useChromeGlass();
  return <View style={{ minHeight: CHROME_TAB_BAR_HEIGHT, borderBottomWidth: 1, borderBottomColor: glass ? "rgba(255,255,255,0.08)" : c.border, flexDirection: "row", backgroundColor: glass ? "transparent" : c.background }}>
    {EXPLORE_TABS.map((item) => <Pressable key={item} accessibilityRole="tab" accessibilityLabel={item} accessibilityState={{ selected: value === item }} onPress={() => { if (item !== value) haptic("step"); onPress(item); }} style={{ flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center" }}>
      <TabLabel label={item} selected={value === item} />
    </Pressable>)}
    {indicator ?? <View pointerEvents="none" style={{ position: "absolute", bottom: -1, left: `${EXPLORE_TABS.indexOf(value) * 25}%`, width: "25%", height: 3, backgroundColor: (c.accentFill ?? c.accent), borderRadius: 3 }} />}
  </View>;
}
