import { useStrings } from "../data/languages";
import { useEffect, useState } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { Icon, useUI } from "../design/ui";

export function ViewModeToggle({ view, onChange }: { view: "Cards" | "List"; onChange: (view: "Cards" | "List") => void }) {
  const t = useStrings();
  const { c } = useUI();
  return <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 2, padding: 2, borderRadius: 20, backgroundColor: c.surface }}>
    {([{ value: "Cards", icon: "grid-outline" }, { value: "List", icon: "list-outline" }] as const).map((option) => <Pressable key={option.value} accessibilityRole="tab" accessibilityLabel={t(`${option.value} view`)} accessibilityState={{ selected: view === option.value }} onPress={() => onChange(option.value)} style={({ pressed }) => ({ width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: view === option.value ? c.accentSoft : "transparent", opacity: pressed ? 0.7 : 1 })}><Icon name={option.icon} size={17} color={view === option.value ? c.accent : c.muted} /></Pressable>)}
  </View>;
}

export function MergeSeasonsToggle({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  const [position] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.spring(position, { toValue: value ? 1 : 0, damping: 20, stiffness: 280, useNativeDriver: true, isInteraction: false }).start();
  }, [position, value]);
  const thumbStyle = { transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, 18] }) }] };
  return <Pressable accessibilityRole="switch" accessibilityLabel={t("Merge seasons")} accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 4, opacity: pressed ? 0.7 : 1 })}>
    <Text style={[s.small, { fontSize: 12, color: c.text, fontWeight: "600" }]}>{t("Merge")}</Text>
    <View style={{ width: 42, height: 24, padding: 2, borderRadius: 12, borderWidth: value ? 0 : 1, borderColor: c.border, backgroundColor: value ? (c.accentFill ?? c.accent) : c.surface, justifyContent: "center" }}>
      <Animated.View style={[{ width: 18, height: 18, borderRadius: 9, backgroundColor: value ? c.accentText : c.muted }, thumbStyle]} />
    </View>
  </Pressable>;
}
