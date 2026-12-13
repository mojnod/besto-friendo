import { tasteLayout } from "../design/taste-layout";
import { useStrings } from "../data/languages";
import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { LoadingSpinner } from "../components/loading-spinner";
import { ArchetypeBars, TraitChips, TypeRadar, familyColor } from "../components/besto-type-card";
import { BestoTypeShareCard } from "../components/besto-type-share-card";
import { ARCHETYPE_TINT, ArchetypePair, useArtReady } from "../components/archetype-art";
import { BestoWash } from "../design/besto-wash";
import { tokensFromPreset, type CustomTheme } from "../design/custom-theme";
import { heavy } from "../design/fonts";
import { ThemePreviewProvider, useTheme } from "../design/theme";
import { currentUserId } from "../data/session";
import { ARCHETYPE_BY_AXIS, AXES, BESTO_TYPE_MIN_TITLES, FAMILY_BY_ID, useBestoProfile, type BestoType } from "../data/besto-type";

type View3 = "overall" | "anime" | "manga";
const LABELS: Record<View3, string> = { overall: "Overall", anime: "Anime", manga: "Manga" };
const DARK_WASH_THEME: CustomTheme = {
  version: 2,
  id: "00000000-0000-0000-0000-000000000000",
  name: "Besto",
  dark: true,
  tokens: tokensFromPreset("classic"),
};

/** A member's Besto Type in full: card, radar, all twelve archetypes, families and fan traits, for anime, manga and both. */
export default function BestoTypeScreen() {
  const t = useStrings();
  const { c, s } = useUI();
  const { dark } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; name?: string }>();
  const viewer = currentUserId();
  const userId = params.id || viewer;
  const own = userId === viewer;
  const profile = useBestoProfile(userId, own);
  const [view, setView] = useState<View3>("overall");
  const type: BestoType | null = !profile ? null : view === "overall" ? profile.overall : profile[view];
  const heading = own ? t("Your Besto Type") : params.name ? t("{name}'s Besto Type").replace("{name}", () => params.name!) : t("Besto Type");
  const [artReady, markArtReady] = useArtReady(type ? `${type.primary.id}:${type.secondary.id}` : "");
  const { width, fontScale } = useWindowDimensions();
  const { split, contentWidth, gap, panelWidth: pairWidth } = tasteLayout(width, fontScale);
  const overDark = Boolean(type);

  // Shares the Besto Type as an image (BestoTypeShareCard, drawn off screen below), not a line of text.
  const shareCard = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  const share = async () => {
    if (!profile || sharing) return;
    setSharing(true);
    try {
      const uri = await captureRef(shareCard, { format: "png", result: "tmpfile", width: 1080, height: 1920 });
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: heading });
    } catch { /* the member closed the sheet, or the capture failed: nothing to undo */ }
    finally { setSharing(false); }
  };

  const barsAndTraits = type ? <>
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { color: "#FFFFFF" }]}>{t("All Twelve Archetypes")}</Text>
      <Text style={[s.small, { color: "#D0D2D8" }]}>{t("The top two name the type. 50 is typical for AniList. Ratings, favorites and progress affect this ranking.")}</Text>
      <ArchetypeBars type={type} glass />
    </View>
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { color: "#FFFFFF" }]}>{t("Families")}</Text>
      {type.families.map(({ family, score }) => <View key={family.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: family.color }} />
        <View style={{ flex: 1 }}><Text style={[s.small, { color: "#FFFFFF", fontWeight: "800" }]}>{t(family.name)}</Text><Text style={[s.small, { fontSize: 11, color: "#D0D2D8" }]}>{t(FAMILY_BY_ID[family.id].tagline)}</Text></View>
        <Text style={[s.small, { color: "#E4E5EA", fontVariant: ["tabular-nums"] }]}>{Math.round(score)}</Text>
      </View>)}
    </View>
    {!!profile?.traits.length && <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { color: "#FFFFFF" }]}>{t("Fan Traits")}</Text>
      <TraitChips traits={profile.traits} />
    </View>}
  </> : null;

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: overDark ? "#0B0B0D" : c.background }}>
    <Stack.Screen options={{ headerShown: false }} />
    {type && <BestoWash first={familyColor(type.primary)} second={ARCHETYPE_TINT[type.secondary.id]} shape="tall" strength={0.72} />}
    <View style={{ minHeight: 54, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 4 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={({ pressed }) => ({ width: 48, height: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
        <Icon name="arrow-back" size={24} color={overDark ? "#FFFFFF" : undefined} />
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { flex: 1, fontSize: 22, lineHeight: 28 }, overDark && { color: "#FFFFFF" }]}>{heading}</Text>
      {profile && profile.overall.confidence !== "none" && <Pressable accessibilityRole="button" accessibilityLabel={t("Share Besto Type")} accessibilityState={{ busy: sharing }} disabled={sharing} onPress={() => void share()} style={{ width: 44, height: 44, opacity: sharing ? 0.5 : 1, alignItems: "center", justifyContent: "center" }}>
        <Icon name="share-social-outline" color={overDark ? "#FFFFFF" : undefined} />
      </Pressable>}
    </View>
    {profile === undefined ? <LoadingSpinner label="Working out the Besto Type" />
      : !profile || profile.overall.confidence === "none" ? <View style={{ padding: 20, gap: 10 }}>
        <Text style={s.sectionTitle}>{t("Not enough to go on yet")}</Text>
        <Text style={s.body}>{own ? t("Rate {n} anime or manga on AniList. Your type appears automatically.").replace("{n}", String(BESTO_TYPE_MIN_TITLES)) : t("Their AniList list is private or too short to work out a Besto Type.")}</Text>
        {own && <Pressable accessibilityRole="button" onPress={() => router.push("/quick-rate")} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>{t("Rate a few titles")}</Text></Pressable>}
      </View>
      : <ScrollView contentContainerStyle={{ padding: 20, gap: 22, paddingBottom: 30 + insets.bottom, maxWidth: contentWidth, width: "100%", alignSelf: "center" }}>
        <View accessibilityRole="tablist" style={{ flexDirection: "row", padding: 3, borderRadius: 22, backgroundColor: "rgba(255, 255, 255, 0.1)", borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.14)" }}>
          {(["overall", "anime", "manga"] as View3[]).map((option) => {
            const available = option === "overall" || Boolean(profile[option] && profile[option]!.confidence !== "none");
            const selected = view === option;
            return <Pressable key={option} accessibilityRole="tab" accessibilityState={{ selected, disabled: !available }} disabled={!available} onPress={() => setView(option)} style={({ pressed }) => ({ flex: 1, minHeight: 36, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: selected ? "#FFFFFF" : "transparent", opacity: pressed ? 0.7 : 1 })}>
              <Text style={[s.small, { color: selected ? "#0B0B0D" : available ? "#E4E5EA" : "#FFFFFF55", fontWeight: "800" }]}>{t(LABELS[option])}</Text>
            </Pressable>;
          })}
        </View>
        {type && <>
          <View style={{ flexDirection: split ? "row" : "column", gap }}>
            <View style={{ flex: split ? 1 : undefined, gap: 22 }}>
              <View style={{ alignItems: "center", gap: 6, opacity: artReady ? 1 : 0 }}>
                <ArchetypePair primary={type.primary.id} secondary={type.secondary.id} width={pairWidth} onReady={markArtReady} style={{ marginBottom: -Math.round(pairWidth * 0.06) }} />
                <Text style={[s.small, { fontSize: 12, textAlign: "center" }]}>
                  <Text style={{ color: familyColor(type.primary), fontWeight: "800" }}>{t(FAMILY_BY_ID[type.primary.family].name)}</Text>
                  {type.confidence === "provisional" ? <Text style={{ color: "#B4B7BF" }}>{"  ·  " + t("Still forming")}</Text> : null}
                </Text>
                <Text accessibilityRole="header" style={{ color: "#FFFFFF", fontSize: 32, lineHeight: 37, letterSpacing: -0.5, textAlign: "center", ...heavy() }}>
                  {t(type.primary.name)} <Text style={{ color: "#B4B7BF" }}>×</Text> {t(type.secondary.short)}
                </Text>
                <Text style={[s.body, { color: "#E4E5EA", textAlign: "center", marginTop: 2 }]}>{t(type.primary.blurb)}</Text>
              </View>
              <View style={{ paddingVertical: 14 }}>
                <TypeRadar axes={type.axes} color={familyColor(type.primary)} size={Math.min(270, pairWidth - 28)} overArtwork />
              </View>
              <View style={{ alignItems: "center", gap: 4 }}>
                <Text style={[s.small, { color: "#E4E5EA", textAlign: "center" }]}><Text style={{ fontWeight: "800", color: "#FFFFFF" }}>{t("Loves")} </Text>{t(type.primary.loves)}</Text>
                <Text style={[s.small, { fontSize: 11, color: "#B4B7BF", textAlign: "center" }]}>{t(type.basis === 1 ? "From {n} title" : "From {n} titles").replace("{n}", String(type.basis))}</Text>
              </View>
            </View>
            <View style={{ flex: split ? 1 : undefined, gap: 22 }}>
              <RatedHighest type={type} own={own} />
              {dark ? barsAndTraits : <ThemePreviewProvider theme={DARK_WASH_THEME}>{barsAndTraits}</ThemePreviewProvider>}
            </View>
          </View>
        </>}
        <Pressable accessibilityRole="link" onPress={() => router.push("/archetypes" as never)} style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, opacity: pressed ? 0.7 : 1 })}>
          <Icon name="compass-outline" color="#FFFFFF" />
          <Text style={[s.link, { flex: 1, color: "#FFFFFF" }]}>{t("Meet all 12 archetypes")}</Text>
          <Icon name="chevron-forward" size={18} color="#B4B7BF" />
        </Pressable>
        <Text style={[s.small, { fontSize: 11, color: "#B4B7BF" }]}>{t("Calculated on this device from AniList history, progress, favourites and ratings compared with a typical fan.")}</Text>
      </ScrollView>}
    {profile && profile.overall.confidence !== "none" && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: "absolute", left: -10000, top: 0 }}>
      <BestoTypeShareCard profile={profile} captureRef={shareCard} who={own ? t("MY BESTO TYPE") : heading} />
    </View>}
  </SafeAreaView>;
}

/**
 * The archetypes whose titles this member scores above their own average: the part of the type that predicts what they
 * will enjoy next (the radar above shows what they watch and read most).
 */
function RatedHighest({ type, own }: { type: BestoType; own: boolean }) {
  const { s } = useUI();
  const t = useStrings();
  const top = AXES.map((axis) => ({ archetype: ARCHETYPE_BY_AXIS[axis], likes: type.likes[axis] }))
    .filter((entry) => entry.likes >= 55)
    .sort((a, b) => b.likes - a.likes)
    .slice(0, 3);
  return <View style={{ gap: 10 }}>
    <View style={{ gap: 2 }}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { color: "#FFFFFF" }]}>{t(own ? "What You Rate Highest" : "What They Rate Highest")}</Text>
      <Text style={[s.small, { color: "#D0D2D8" }]}>{t("50 is average for this member. Higher scores mean better ratings than usual.")}</Text>
    </View>
    {top.length ? top.map(({ archetype, likes }) => <View key={archetype.id} accessible accessibilityLabel={`${t(archetype.name)}, ${t("{n} out of 100").replace("{n}", String(likes))}`} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: familyColor(archetype) }} />
        <Text style={[s.cardTitle, { flex: 1, fontSize: 14, color: "#FFFFFF" }]}>{t(archetype.name)}</Text>
        <Text style={[s.small, { color: "#E4E5EA", fontVariant: ["tabular-nums"] }]}>{likes}</Text>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: "rgba(255, 255, 255, 0.12)", overflow: "hidden" }}><View style={{ width: `${likes}%`, height: 6, backgroundColor: familyColor(archetype) }} /></View>
      <Text style={[s.small, { fontSize: 11, color: "#D0D2D8" }]}>{t(archetype.loves)}</Text>
    </View>) : <Text style={[s.small, { color: "#D0D2D8" }]}>{t(own ? "Your scores do not lean toward any archetype yet. Rate more titles to see it." : "Their scores do not lean toward any archetype yet.")}</Text>}
  </View>;
}
