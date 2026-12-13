import { useStrings } from "../data/languages";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { Icon, useUI } from "../design/ui";

/**
 * The top bar of every pushed screen: back arrow, title, and optional actions on the right.
 * One size and spacing everywhere, so moving between Settings, Messages and posts never shifts the title.
 */
export function ScreenHeader({ title, onBack = () => router.back(), backLabel = "Back", right }: { title: string; onBack?: () => void; backLabel?: string; right?: ReactNode }) {
  const t = useStrings();
  const { s } = useUI();
  return <View style={{ minHeight: 54, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 4 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={t(backLabel)} onPress={onBack} style={({ pressed }) => ({ width: 48, height: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
      <Icon name="arrow-back" size={24} />
    </Pressable>
    <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { flex: 1, fontSize: 22, lineHeight: 28 }]}>{t(title)}</Text>
    {right}
  </View>;
}
