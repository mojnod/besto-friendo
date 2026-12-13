import { useStrings } from "../data/languages";
import { memo, useLayoutEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Image } from "expo-image";
import { useUI } from "../design/ui";
import { ChromeBackdrop, useChromeGlass } from "../design/chrome-blur";
import { haptic } from "../design/haptics";
import { CHROME_ICON_SOURCES, type ChromeIconName } from "../design/chrome-icons";

export const MAIN_TAB_BAR_HEIGHT = 54;
const ICON_FRAME_SIZE = 26;
const AVATAR_SIZE = 22;

// Artwork has different built-in margins: aim for ~20dp visible height, not equal font sizes.
export const destinations: { name: string; title: string; icon: ChromeIconName; active: ChromeIconName; size: number }[] = [
  { name: "index", title: "Home", icon: "home-outline", active: "home", size: 26 },
  { name: "community", title: "Socials", icon: "people-outline", active: "people", size: 24 },
  { name: "library", title: "Library", icon: "library-outline", active: "library", size: 20 },
  { name: "lookup", title: "Search", icon: "search-outline", active: "search", size: 24 },
  { name: "profile", title: "Profile", icon: "person-outline", active: "person", size: 26 },
];

/** The same five buttons in the live app and the Theme Studio preview. */
/** Memoised: the bar around it re-renders each time it hides or comes back on a scroll. */
export const MainTabBar = memo(function MainTabBar({ selected, avatarUrl, onAvatarError, onNavigate }: {
  selected?: string; avatarUrl?: string | null; onAvatarError?: () => void;
  onNavigate: (name: string) => void;
}) {
  const t = useStrings();
  const { c } = useUI();
  const selectedIndex = destinations.findIndex((destination) => destination.name === selected);
  // The tapped tab lights up at once, before the navigator has rendered it; the navigator's answer then takes over.
  // Plain React state, not a Reanimated value: on the new architecture a later re-render of this bar put the
  // animated slot back where it was first drawn, so Library could open with Home still lit.
  const [tapped, setTapped] = useState<number | null>(null);
  useLayoutEffect(() => { setTapped(null); }, [selectedIndex]);
  const shown = tapped ?? selectedIndex;
  const glass = useChromeGlass();
  // Under the glass the bar is see-through; the selected slot carries its own glass so it still covers the plain icon.
  const backgroundColor = glass ? "transparent" : c.navigationBackground ?? c.background;
  const selectedTint = c.navigationSelected ?? c.accent;
  const inactiveTint = c.navigationIcon ?? c.text;
  const cellWidth = 100 / destinations.length;
  // One clipped slot shows the selected icon. Independent opacity updates on the
  // buttons could leave both the old and new icon selected during a native commit.
  const slotStyle = { left: `${Math.max(0, shown) * cellWidth}%` as const, opacity: shown < 0 ? 0 : 1 };
  const stripStyle = { left: `${-Math.max(0, shown) * 100}%` as const };
  function artwork(destination: (typeof destinations)[number], active: boolean) {
    const tint = active ? selectedTint : inactiveTint;
    return destination.name === "profile" && avatarUrl
      ? <Image source={{ uri: avatarUrl }} cachePolicy="memory-disk" transition={0} contentFit="cover" accessible={false} onError={active ? undefined : onAvatarError} style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2, borderWidth: active ? 2 : 0, borderColor: tint, opacity: active ? 1 : 0.82 }} />
      // Android SVG drawables need a fresh native image when the palette changes.
      : <Image key={tint} source={CHROME_ICON_SOURCES[active ? destination.active : destination.icon]} tintColor={tint} cachePolicy="memory" accessible={false} contentFit="contain" transition={0} style={{ width: destination.size, height: destination.size }} />;
  }
  return <View style={{ height: MAIN_TAB_BAR_HEIGHT, flexDirection: "row", alignItems: "center", backgroundColor }}>
    {destinations.map((destination, index) => {
      const focused = selected === destination.name;
      return <Pressable key={destination.name} accessibilityRole="tab" accessibilityLabel={t(destination.title)} accessibilityState={{ selected: focused }} onPress={() => {
        setTapped(index);
        if (!focused) haptic("step");
        onNavigate(destination.name);
      }} style={({ pressed }) => ({ flex: 1, minWidth: 48, minHeight: 48, height: MAIN_TAB_BAR_HEIGHT, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}>
        <View pointerEvents="none" style={{ width: ICON_FRAME_SIZE, height: ICON_FRAME_SIZE, alignItems: "center", justifyContent: "center" }}>
          {artwork(destination, false)}
        </View>
      </Pressable>;
    })}
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ position: "absolute", top: 0, bottom: 0, width: `${cellWidth}%`, overflow: "hidden", backgroundColor }, slotStyle]}>
      {glass && <ChromeBackdrop />}
      <View style={[{ position: "absolute", top: 0, bottom: 0, width: `${destinations.length * 100}%`, flexDirection: "row" }, stripStyle]}>
        {destinations.map((destination) => <View key={destination.name} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>{artwork(destination, true)}</View>)}
      </View>
    </View>
  </View>;
});
