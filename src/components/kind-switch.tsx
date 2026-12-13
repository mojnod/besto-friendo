import { useStrings } from "../data/languages";
import { Pressable, Text, View } from "react-native";
import { haptic } from "../design/haptics";
import { useUI } from "../design/ui";
import type { MediaKind } from "../data/anime";

/** Anime | Manga, for the Library and the profile's Library and Stats. Counts show only once they are known. */
export function KindSwitch({ value, onChange, counts }: { value: MediaKind; onChange: (kind: MediaKind) => void; counts?: Partial<Record<MediaKind, number>> }) {
  const t = useStrings();
  const { c } = useUI();
  return <View accessibilityRole="tablist" style={{ flexDirection: "row", alignSelf: "flex-start", gap: 2, padding: 2, borderRadius: 20, backgroundColor: c.surface }}>
    {(["anime", "manga"] as const).map((kind) => {
      const selected = value === kind;
      const label = t(kind === "anime" ? "Anime" : "Manga");
      const count = counts?.[kind];
      return <Pressable key={kind} accessibilityRole="tab" accessibilityLabel={count != null ? `${label}, ${count}` : label} accessibilityState={{ selected }}
        onPress={() => { if (!selected) { haptic("step"); onChange(kind); } }}
        style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 18, backgroundColor: selected ? c.accentSoft : "transparent", opacity: pressed ? 0.7 : 1 })}>
        <Text style={{ color: selected ? c.accent : c.muted, fontSize: 13, fontWeight: "800" }}>{label}</Text>
        {count != null && <Text style={{ color: selected ? c.accent : c.muted, fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{count.toLocaleString()}</Text>}
      </Pressable>;
    })}
  </View>;
}
