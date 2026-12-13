import { localizeEvidence } from "../data/strings";
import { useStrings } from "../data/languages";
import { lift, StaticWash } from "../design/besto-wash";
import { heavy } from "../design/fonts";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Icon, raised, useUI } from "../design/ui";
import { withAlpha } from "../data/chart-colors";
import { currentUserId } from "../data/session";
import { getCachedQuickLogLibrary } from "../data/quick-log";
import {
  ARCHETYPE_BY_AXIS, AXES, AXIS_LABELS, BESTO_TYPE_MIN_TITLES, FAMILY_BY_ID, tasteCount, useBestoProfile,
  type Archetype, type AxisVector, type BestoProfile, type BestoType, type TraitResult,
} from "../data/besto-type";
import { radarPoint, typeRadarSource, RADAR_VIEWBOX } from "../design/type-radar";

export const familyColor = (archetype: Archetype) => FAMILY_BY_ID[archetype.family].color;

/** The 12-axis taste radar, with the axis names around it. A second shape (`compare`) is drawn dashed. */
export function TypeRadar({ axes, color, size = 240, compare, labels = true, overArtwork = false, onReady, onError }: { axes: AxisVector; color: string; size?: number; compare?: { axes: AxisVector; color: string }; labels?: boolean; overArtwork?: boolean; onReady?: () => void; onError?: () => void }) {
  const t = useStrings();
  const { c } = useUI();
  const grid = overArtwork ? "rgba(235, 239, 251, 0.48)" : withAlpha(c.muted, 0.35);
  const source = useMemo(() => typeRadarSource(axes, color, grid, compare), [axes, color, grid, compare]);
  const scale = size / RADAR_VIEWBOX;
  const labelFont = overArtwork ? size * 0.046 : 10;
  const labelWidth = overArtwork ? size * 0.46 : 76;
  const ranked = AXES.map((axis) => `${t(AXIS_LABELS[axis])} ${Math.round(axes[axis])}`).join(", ");
  return <View accessible accessibilityRole="image" accessibilityLabel={`Taste radar: ${ranked}`} style={{ width: size, height: size, alignSelf: "center" }}>
    <Image source={{ uri: source }} contentFit="contain" transition={0} onDisplay={onReady} onError={onError} style={{ width: size, height: size }} />
    {labels && AXES.map((axis, index) => {
      const point = radarPoint(index, 100, overArtwork ? 99 : undefined);
      const score = axes[axis];
      const strong = score >= 60;
      const muted = overArtwork ? "#C9CAD3" : c.muted;
      return <Text key={axis} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={!overArtwork} style={[
        { position: "absolute", width: labelWidth, left: point.x * scale - labelWidth / 2, top: point.y * scale - labelFont * 0.8, textAlign: "center", fontSize: labelFont, fontWeight: overArtwork ? "400" : strong ? "800" : "600", color: strong ? familyColor(ARCHETYPE_BY_AXIS[axis]) : muted },
        overArtwork && { textShadowColor: "#05050A", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
      ]}>{t(axis === "experimental" ? "Offbeat" : AXIS_LABELS[axis])}</Text>;
    })}
  </View>;
}

/** The twelve archetypes as bars, strongest first, each in its family's colour. */
export function ArchetypeBars({ type, limit = 12, glass = false }: { type: BestoType; limit?: number; glass?: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  return <View style={{ gap: 9 }}>
    {type.ranked.slice(0, limit).map(({ archetype, score }) => {
      const color = familyColor(archetype);
      return <Pressable key={archetype.id} accessibilityRole="link" accessibilityLabel={`${t(archetype.name)}, ${t("{n} out of 100").replace("{n}", String(Math.round(score)))}`} onPress={() => router.push({ pathname: "/archetypes", params: { focus: archetype.id } } as never)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, opacity: pressed ? 0.7 : 1 })}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[s.small, { width: 108, color: c.text, fontWeight: archetype.id === type.primary.id ? "800" : "600" }]}>{t(archetype.short)}</Text>
        {/* Over a wash (`glass`): a frosted track and a fill that brightens towards its end, so the bars glow with the
            light instead of sitting on it as flat blocks. */}
        <View style={{ flex: 1, height: glass ? 8 : 9, borderRadius: 5, backgroundColor: glass ? "rgba(255,255,255,0.1)" : c.border, overflow: "hidden" }}>
          {glass
            ? <LinearGradient colors={[withAlpha(color, 0.45), lift(color, 0.25)]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ width: `${Math.max(3, Math.round(score))}%`, height: 8, borderRadius: 5 }} />
            : <View style={{ width: `${Math.max(3, Math.round(score))}%`, height: 9, borderRadius: 5, backgroundColor: color }} />}
        </View>
        <Text style={[s.small, { width: 26, textAlign: "right", fontVariant: ["tabular-nums"] }]}>{Math.round(score)}</Text>
      </Pressable>;
    })}
  </View>;
}

/** Fan-behaviour traits (Completionist, Seasonal Addict …), separate from the archetypes. */
export function TraitChips({ traits }: { traits: TraitResult[] }) {
  const t = useStrings();
  const { c, s } = useUI();
  if (!traits.length) return null;
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
    {traits.map(({ trait, evidence: raw }) => {
      const evidence = localizeEvidence(raw, t);
      return <View key={trait.id} accessible accessibilityLabel={`${t(trait.name)}: ${evidence}`} style={{ paddingHorizontal: 11, paddingVertical: 7, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 2, maxWidth: "100%" }}>
      <Text style={[s.small, { color: c.text, fontWeight: "800" }]}>{t(trait.name)}</Text>
      <Text numberOfLines={2} style={[s.small, { fontSize: 11 }]}>{evidence}</Text>
    </View>;
    })}
  </View>;
}

/** A member's Besto Type as a card: their name on the left, their own radar shape on the right, and their three
 *  strongest pulls as figures. The radar is the one thing on the card nobody else's looks like. `compact` is Home's
 *  version: no blurb and a smaller radar, so it does not take over the page. */
export function BestoTypeCard({ profile, onPress, title, compact = false }: { profile: BestoProfile; onPress?: () => void; title?: string; compact?: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  const type = profile.overall;
  const color = familyColor(type.primary);
  const family = FAMILY_BY_ID[type.primary.family];
  const label = <Text numberOfLines={1} style={[s.small, { fontSize: 12 }]}>
    {/* Home already heads the card "Your Besto Type", so without a title the family stands alone. */}
    {title && <>{title}<Text style={{ color: c.muted }}>{"  ·  "}</Text></>}<Text style={{ color, fontWeight: "700" }}>{t(family.name)}</Text>
    {type.confidence === "provisional" && <Text style={{ color: c.muted }}>{"  ·  " + t("Still forming")}</Text>}
  </Text>;
  const figures = (size: number) => type.ranked.slice(0, 3).map(({ archetype, score }) => <View key={archetype.id} style={[{ gap: 1 }, compact ? null : { flex: 1 }]}>
    <Text style={{ color: familyColor(archetype), fontSize: size, lineHeight: size + 4, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{Math.round(score)}</Text>
    <Text numberOfLines={1} style={[s.small, { fontSize: compact ? 11 : 12, lineHeight: compact ? 14 : 16, color: c.text }]}>{t(archetype.short)}</Text>
  </View>);
  return <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [raised(c), { borderRadius: 20, overflow: "hidden", opacity: pressed ? 0.8 : 1 }]}>
    <StaticWash shape="wide" first={color} second={familyColor(type.secondary)} />
    {compact
      // The radar sits against the right edge and the text keeps clear of it, except the scores row, which may run
      // under the radar's empty bottom-left corner so three names fit without squeezing.
      ? <View style={{ padding: 14, paddingRight: 132, gap: 2 }}>
        {label}
        <Text accessibilityRole="header" numberOfLines={2} style={[s.title, { fontSize: 20, lineHeight: 24, letterSpacing: -0.2 }, heavy()]}>{t(profile.overall.primary.name)} × {t(profile.overall.secondary.short)}</Text>
        <View style={{ flexDirection: "row", gap: 16, marginTop: 8, marginRight: -110 }}>{figures(17)}</View>
        <View pointerEvents="none" style={{ position: "absolute", right: 8, top: 0, bottom: 0, justifyContent: "center" }}>
          <TypeRadar axes={type.axes} color={lift(color, 0.7)} size={116} labels={false} />
        </View>
      </View>
      : <View style={{ padding: 16, gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            {label}
            <Text accessibilityRole="header" style={[s.title, { fontSize: 26, lineHeight: 31, letterSpacing: -0.3 }, heavy()]}>{t(profile.overall.primary.name)} × {t(profile.overall.secondary.short)}</Text>
            <Text numberOfLines={3} style={[s.small, { marginTop: 2 }]}>{t(type.primary.blurb)}</Text>
          </View>
          <TypeRadar axes={type.axes} color={lift(color, 0.7)} size={136} labels={false} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {figures(22)}
          {onPress && <Icon name="chevron-forward" size={18} color={c.muted} />}
        </View>
      </View>}
  </Pressable>;
}

/** Home's card: the member's own Besto Type, or how far they are from unlocking it. */
export function BestoTypeHomeCard() {
  const t = useStrings();
  const { c, s } = useUI();
  const userId = currentUserId();
  const profile = useBestoProfile(userId, true);
  const library = userId ? getCachedQuickLogLibrary(userId) : null;
  const count = library ? tasteCount(library) : 0;
  if (!userId) return null;
  if (profile && profile.overall.confidence !== "none") return <View style={{ gap: 10 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>{t("Your Besto Type")}</Text>
    <BestoTypeCard compact profile={profile} onPress={() => router.push("/besto-type" as never)} />
  </View>;
  const left = Math.max(0, BESTO_TYPE_MIN_TITLES - count);
  return <View style={{ gap: 10 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>{t("Your Besto Type")}</Text>
    <Pressable accessibilityRole="button" onPress={() => router.push("/quick-rate")} style={({ pressed }) => ({ padding: 16, gap: 10, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.8 : 1 })}>
      <Text style={s.cardTitle}>{profile === undefined ? t("Working out your type…") : t(left === 1 ? "{n} more title to unlock" : "{n} more titles to unlock").replace("{n}", String(left))}</Text>
      <Text style={s.small}>{t("Rate {n} anime or manga on AniList. Your type appears automatically.").replace("{n}", String(BESTO_TYPE_MIN_TITLES))}</Text>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.border, overflow: "hidden" }}>
        <View style={{ width: `${Math.round((Math.min(count, BESTO_TYPE_MIN_TITLES) / BESTO_TYPE_MIN_TITLES) * 100)}%`, height: 8, borderRadius: 4, backgroundColor: (c.accentFill ?? c.accent) }} />
      </View>
    </Pressable>
  </View>;
}
