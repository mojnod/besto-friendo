import { Text, View } from "react-native";
import { useUI } from "../design/ui";

/** The first letter of a member's name, as the website's avatar placeholder shows it. */
export function AvatarInitial({ name, size }: { name: string | null | undefined; size: number }) {
  const { c } = useUI();
  return <View accessibilityElementsHidden style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center" }}>
    <Text style={{ color: c.accent, fontSize: Math.max(9, Math.round(size * 0.4)), fontWeight: "800" }}>{(name?.trim() || "?").slice(0, 1).toUpperCase()}</Text>
  </View>;
}
