import { useStrings } from "../data/languages";
import { Pressable, Switch, Text, View } from "react-native";
import { router } from "expo-router";
import { useTheme, palettes, type Palette } from "../design/theme";
import type { ThemeColors } from "../design/palettes";
import { Icon, Page, useUI } from "../design/ui";
import { useAnimationSetting } from "../design/motion";
import { useHapticsSetting } from "../design/haptics";
import { AppIconPicker } from "../components/app-icon-picker";

const PRESETS = Object.keys(palettes) as Palette[];

/**
 * Theme, app icon and the two motion switches, on one screen: the themes sit in a single row beside Theme Studio, so the
 * app icons are in view without scrolling. The header already says "Appearance", so the page has no title of its own.
 */
export default function Appearance() {
  const t = useStrings();
  const { palette, setPalette, custom, colors } = useTheme();
  const { c, s } = useUI();
  const animation = useAnimationSetting();
  const haptics = useHapticsSetting();
  const thumb = "#FFFFFF";

  return <Page>
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t("Theme")}</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 12 }}>
        {PRESETS.map((key) => <ThemeCard key={key} label={palettes[key].label} line={palettes[key].dark ? "Dark" : "Light"} colors={palettes[key].colors}
          selected={!custom && palette === key} onPress={() => setPalette(key)} />)}
        <ThemeCard label={t("Theme Studio")} line={custom ? custom.name : "Your own colours"} colors={custom ? colors : null} selected={!!custom} studio
          onPress={() => router.push("/theme-studio")} />
      </View>
    </View>

    <AppIconPicker />

    <View style={{ borderRadius: 16, backgroundColor: c.surface, paddingHorizontal: 14 }}>
      <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text style={[s.cardTitle, { flex: 1 }]}>{t("Animations")}</Text>
        {animation.phoneReduced && <Text style={s.small}>{t("Off in phone settings")}</Text>}
        <Switch accessibilityLabel={t("Animations")} value={animation.enabled && !animation.phoneReduced} disabled={animation.phoneReduced} onValueChange={animation.setEnabled}
          trackColor={{ true: c.accentFill ?? c.accent, false: c.border }} thumbColor={thumb} />
      </View>
      {haptics.available && <View style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 10 }}>
        <View style={{ flex: 1, gap: 2 }}><Text style={s.cardTitle}>{t("Haptics")}</Text><Text style={s.small}>{t("A light tap on buttons, tabs and sliders.")}</Text></View>
        <Switch accessibilityLabel={t("Haptics")} value={haptics.enabled} onValueChange={haptics.setEnabled} trackColor={{ true: c.accentFill ?? c.accent, false: c.border }} thumbColor={thumb} />
      </View>}
    </View>
  </Page>;
}

/**
 * One theme, as a small picture of the app in its colours. The Theme Studio card shows the custom theme in use, or a
 * palette icon when none is.
 */
function ThemeCard({ label, line, colors, selected, studio, onPress }: { label: string; line: string; colors: ThemeColors | null; selected: boolean; studio?: boolean; onPress: () => void }) {
  const { c, s } = useUI();
  return <Pressable accessibilityRole={studio ? "link" : "radio"} accessibilityState={studio ? undefined : { checked: selected }} accessibilityLabel={`${label}. ${line}${studio && selected ? ". In use" : ""}`}
    onPress={onPress} style={({ pressed }) => ({ flex: 1, borderRadius: 16, overflow: "hidden", backgroundColor: c.surface, borderWidth: 2, borderColor: selected ? (c.accentFill ?? c.accent) : "transparent", opacity: pressed ? 0.8 : 1 })}>
    <View style={{ height: 84 }}>
      {colors ? <Preview t={colors} /> : <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.secondarySurface }}><Icon name="color-palette-outline" size={28} color={c.accent} /></View>}
      {selected && <View style={{ position: "absolute", top: 8, right: 8, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: c.accentFill ?? c.accent }}>
        <Icon name="checkmark" size={14} color={c.accentText} />
      </View>}
    </View>
    <View style={{ paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 4 }}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={[s.cardTitle, { fontSize: 14 }]}>{label}</Text>
        <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{line}</Text>
      </View>
      {studio && <Icon name="chevron-forward" size={16} />}
    </View>
  </Pressable>;
}

/** A header line, a line of text and a card with a button, in the theme's own colours. */
function Preview({ t }: { t: ThemeColors }) {
  return <View style={{ flex: 1, backgroundColor: t.background, padding: 10, gap: 6 }}>
    <View style={{ width: 26, height: 6, borderRadius: 3, backgroundColor: t.accentFill ?? t.accent }} />
    <View style={{ width: "62%", height: 6, borderRadius: 3, backgroundColor: t.text }} />
    <View style={{ flex: 1, borderRadius: 8, backgroundColor: t.surface, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8 }}>
      <View style={{ width: 14, height: 18, borderRadius: 3, backgroundColor: t.accentSoft }} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ width: "80%", height: 5, borderRadius: 3, backgroundColor: t.text }} />
        <View style={{ width: "50%", height: 4, borderRadius: 2, backgroundColor: t.muted }} />
      </View>
      <View style={{ width: 20, height: 11, borderRadius: 6, backgroundColor: t.accentFill ?? t.accent }} />
    </View>
  </View>;
}
