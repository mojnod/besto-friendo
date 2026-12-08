import { useCallback, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { useUI } from "../design/ui";
import { APP_ICON_CHOICES, canChangeAppIcon, chooseAppIcon, currentAppIcon, type AppIconChoice } from "../data/app-icon";

const GROUPS = [
  { key: "logo", title: "Logo" },
  { key: "wordmark", title: "Wordmark" },
] as const;

/** The home-screen icon: the logo or the wordmark, each dark, white or red. Absent where the app cannot change its icon. */
export function AppIconPicker() {
  const { c, s } = useUI();
  const [current, setCurrent] = useState(currentAppIcon);
  const [note, setNote] = useState("");
  useFocusEffect(useCallback(() => { setCurrent(currentAppIcon()); }, []));

  if (Platform.OS !== "android" || !canChangeAppIcon() || current == null) return null;

  function pick(choice: AppIconChoice) {
    setNote("");
    if (choice.id === current) return;
    try { setCurrent(chooseAppIcon(choice.id)); }
    catch { setNote("Could not change the icon. Try again."); }
  }

  // All six in one row: the two groups side by side, each headed by its name, so the picker takes one line of icons.
  return <View style={{ gap: 10 }}>
    <View style={{ gap: 2 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>App Icon</Text>
      <Text style={s.small}>Changes once you leave the app. Some launchers remove the home screen shortcut when it does.</Text>
    </View>
    <View style={{ flexDirection: "row", gap: 12 }}>
      {GROUPS.map((group) => <View key={group.key} style={{ flex: 1, gap: 6 }}>
        <Text style={[s.small, { fontSize: 12, color: c.text, fontWeight: "800" }]}>{group.title}</Text>
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 6 }}>
          {APP_ICON_CHOICES.filter((choice) => choice.group === group.key).map((choice) => {
            const selected = choice.id === current;
            return <Pressable key={choice.id} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={`${group.title}, ${choice.label}`} onPress={() => pick(choice)} style={({ pressed }) => ({ flex: 1, alignItems: "center", gap: 4, opacity: pressed ? 0.75 : 1 })}>
              <View style={{ width: "100%", padding: 2, borderRadius: 14, borderWidth: 2, borderColor: selected ? (c.accentFill ?? c.accent) : "transparent" }}>
                <Image source={choice.source} contentFit="cover" accessible={false} style={{ width: "100%", aspectRatio: 1, borderRadius: 10 }} />
              </View>
              <Text numberOfLines={1} style={[s.small, { fontSize: 11, color: selected ? c.text : c.muted, fontWeight: selected ? "800" : "600" }]}>{choice.label}</Text>
            </Pressable>;
          })}
        </View>
      </View>)}
    </View>
    {!!note && <Text accessibilityRole="alert" style={s.small}>{note}</Text>}
  </View>;
}
