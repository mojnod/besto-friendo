import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { ScreenHeader } from "../components/screen-header";
import { LoadingSpinner } from "../components/loading-spinner";
import { ArchetypeBars, TraitChips, TypeRadar, familyColor } from "../components/besto-type-card";
import { BestoTypeShareCard } from "../components/besto-type-share-card";
import { ARCHETYPE_TINT, ArchetypePair, useArtReady } from "../components/archetype-art";
import { BestoWash } from "../design/besto-wash";
import { heavy } from "../design/fonts";
import { currentUserId } from "../data/session";
import { ARCHETYPE_BY_AXIS, AXES, BESTO_TYPE_MIN_TITLES, FAMILY_BY_ID, useBestoProfile, type BestoType } from "../data/besto-type";

type View3 = "overall" | "anime" | "manga";
const LABELS: Record<View3, string> = { overall: "Overall", anime: "Anime", manga: "Manga" };

/** A member's Besto Type in full: card, radar, all twelve archetypes, families and fan traits, for anime, manga and both. */
export default function BestoTypeScreen() {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; name?: string }>();
  const viewer = currentUserId();
  const userId = params.id || viewer;
  const own = userId === viewer;
  const profile = useBestoProfile(userId, own);
  const [view, setView] = useState<View3>("overall");
  const type: BestoType | null = !profile ? null : view === "overall" ? profile.overall : profile[view];
  const whose = own ? "Your" : `${params.name || "Their"}’s`;
  const [artReady, markArtReady] = useArtReady(type ? `${type.primary.id}:${type.secondary.id}` : "");
  // The panel's inner width: the page is 620 at most, less the page's and the panel's padding (20 each side).
  const pairWidth = Math.min(useWindowDimensions().width, 620) - 80;

  // Shares the Besto Type as an image (BestoTypeShareCard, drawn off screen below), not a line of text.
  const shareCard = useRef<View>(null);
  const [sharing, setSharing] = useState(false);
  const share = async () => {
    if (!profile || sharing) return;
    setSharing(true);
    try {
      const uri = await captureRef(shareCard, { format: "png", result: "tmpfile", width: 1080, height: 1920 });
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: `${whose} Besto Type` });
    } catch { /* the member closed the sheet, or the capture failed: nothing to undo */ }
    finally { setSharing(false); }
  };

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <Stack.Screen options={{ headerShown: false }} />
    <ScreenHeader title={`${whose} Besto Type`} backLabel="Go back" right={profile && profile.overall.confidence !== "none" ? <Pressable accessibilityRole="button" accessibilityLabel="Share Besto Type" accessibilityState={{ busy: sharing }} disabled={sharing} onPress={() => void share()} style={{ width: 44, height: 44, opacity: sharing ? 0.5 : 1, alignItems: "center", justifyContent: "center" }}><Icon name="share-social-outline" /></Pressable> : undefined} />
    {profile === undefined ? <LoadingSpinner label="Working out the Besto Type" />
      : !profile || profile.overall.confidence === "none" ? <View style={{ padding: 20, gap: 10 }}>
        <Text style={s.sectionTitle}>Not enough to go on yet</Text>
        <Text style={s.body}>{own ? `A Besto Type needs at least ${BESTO_TYPE_MIN_TITLES} titles on your AniList list that you have rated, finished or favourited.` : "Their AniList list is private or too short to work out a Besto Type."}</Text>
        {own && <Pressable accessibilityRole="button" onPress={() => router.push("/quick-rate")} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>Rate a few titles</Text></Pressable>}
      </View>
      : <ScrollView contentContainerStyle={{ padding: 20, gap: 22, paddingBottom: 30 + insets.bottom, maxWidth: 620, width: "100%", alignSelf: "center" }}>
        <View accessibilityRole="tablist" style={{ flexDirection: "row", padding: 3, borderRadius: 22, backgroundColor: c.surface }}>
          {(["overall", "anime", "manga"] as View3[]).map((option) => {
            const available = option === "overall" || Boolean(profile[option] && profile[option]!.confidence !== "none");
            const selected = view === option;
            return <Pressable key={option} accessibilityRole="tab" accessibilityState={{ selected, disabled: !available }} disabled={!available} onPress={() => setView(option)} style={({ pressed }) => ({ flex: 1, minHeight: 36, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: selected ? c.text : "transparent", opacity: pressed ? 0.7 : 1 })}>
              <Text style={[s.small, { color: selected ? c.background : available ? c.text : c.muted, fontWeight: "800" }]}>{LABELS[option]}</Text>
            </Pressable>;
          })}
        </View>
        {type && <>
          {/* The type once, large, over its own light: the same look as the reveal, so the name and the radar are not
              repeated in a card above and a section below. */}
          {/* Held back (invisible, space kept) until both characters have drawn: the card never shows without them. */}
          <View style={{ borderRadius: 24, overflow: "hidden", backgroundColor: "#0B0B0D", padding: 20, gap: 6, opacity: artReady ? 1 : 0 }}>
            <BestoWash first={familyColor(type.primary)} second={ARCHETYPE_TINT[type.secondary.id]} shape="square" />
            {/* The pair's lower edge fades out; the family line tucks up into the fade. */}
            <ArchetypePair primary={type.primary.id} secondary={type.secondary.id} width={pairWidth} onReady={markArtReady} style={{ marginBottom: -Math.round(pairWidth * 0.08) }} />
            <Text style={[s.small, { fontSize: 12 }]}><Text style={{ color: familyColor(type.primary), fontWeight: "800" }}>{FAMILY_BY_ID[type.primary.family].name}</Text>{type.confidence === "provisional" ? <Text style={{ color: c.muted }}>{"  ·  Still forming"}</Text> : null}</Text>
            <Text accessibilityRole="header" style={{ color: "#FFFFFF", fontSize: 30, lineHeight: 35, letterSpacing: -0.5, ...heavy() }}>{type.primary.name} <Text style={{ color: "#B4B7BF" }}>×</Text> {type.secondary.short}</Text>
            <Text style={[s.body, { color: "#E4E5EA", marginTop: 2 }]}>{type.primary.blurb}</Text>
            <View style={{ marginVertical: 6 }}><TypeRadar axes={type.axes} color={familyColor(type.primary)} size={270} /></View>
            <Text style={[s.small, { color: "#D0D2D8" }]}><Text style={{ fontWeight: "800", color: "#FFFFFF" }}>Loves </Text>{type.primary.loves}</Text>
            <Text style={[s.small, { fontSize: 11, color: "#9EA1AA" }]}>From {type.basis} {type.basis === 1 ? "title" : "titles"}</Text>
          </View>
          <RatedHighest type={type} own={own} />
          <View style={{ gap: 12 }}>
            <Text accessibilityRole="header" style={s.sectionTitle}>All Twelve Archetypes</Text>
            <ArchetypeBars type={type} />
          </View>
          <View style={{ gap: 10 }}>
            <Text accessibilityRole="header" style={s.sectionTitle}>Families</Text>
            {type.families.map(({ family, score }) => <View key={family.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: family.color }} />
              <View style={{ flex: 1 }}><Text style={[s.small, { color: c.text, fontWeight: "800" }]}>{family.name}</Text><Text style={[s.small, { fontSize: 11 }]}>{FAMILY_BY_ID[family.id].tagline}</Text></View>
              <Text style={[s.small, { fontVariant: ["tabular-nums"] }]}>{Math.round(score)}</Text>
            </View>)}
          </View>
        </>}
        {!!profile.traits.length && <View style={{ gap: 10 }}>
          <Text accessibilityRole="header" style={s.sectionTitle}>Fan Traits</Text>
          <TraitChips traits={profile.traits} />
        </View>}
        <Pressable accessibilityRole="link" onPress={() => router.push("/archetypes" as never)} style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, opacity: pressed ? 0.7 : 1 })}><Icon name="compass-outline" color={c.link ?? c.accent} /><Text style={[s.link, { flex: 1 }]}>Meet all 12 archetypes</Text><Icon name="chevron-forward" size={18} color={c.muted} /></Pressable>
        <Text style={[s.small, { fontSize: 11 }]}>Worked out on this phone from {own ? "your" : "their"} AniList list: what was watched, read, finished, favourited and how it was rated, compared with a typical fan.</Text>
      </ScrollView>}
    {profile && profile.overall.confidence !== "none" && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: "absolute", left: -10000, top: 0 }}>
      <BestoTypeShareCard profile={profile} captureRef={shareCard} who={own ? "MY BESTO TYPE" : `${(params.name || "THEIR").toUpperCase()}'S BESTO TYPE`} />
    </View>}
  </SafeAreaView>;
}

/**
 * The archetypes whose titles this member scores above their own average: the part of the type that predicts what they
 * will enjoy next (the radar above shows what they watch and read most).
 */
function RatedHighest({ type, own }: { type: BestoType; own: boolean }) {
  const { c, s } = useUI();
  const top = AXES.map((axis) => ({ archetype: ARCHETYPE_BY_AXIS[axis], likes: type.likes[axis] }))
    .filter((entry) => entry.likes >= 55)
    .sort((a, b) => b.likes - a.likes)
    .slice(0, 3);
  return <View style={{ gap: 10 }}>
    <View style={{ gap: 2 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{own ? "What You Rate Highest" : "What They Rate Highest"}</Text>
      <Text style={s.small}>Titles strong in these get {own ? "your" : "their"} best scores, against {own ? "your" : "their"} own average.</Text>
    </View>
    {top.length ? top.map(({ archetype, likes }) => <View key={archetype.id} accessible accessibilityLabel={`${archetype.name}, ${likes} out of 100`} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: familyColor(archetype) }} />
        <Text style={[s.cardTitle, { flex: 1, fontSize: 14 }]}>{archetype.name}</Text>
        <Text style={[s.small, { fontVariant: ["tabular-nums"] }]}>{likes}</Text>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}><View style={{ width: `${likes}%`, height: 6, backgroundColor: familyColor(archetype) }} /></View>
      <Text style={[s.small, { fontSize: 11 }]}>{archetype.loves}</Text>
    </View>) : <Text style={s.small}>{own ? "Your scores do not lean toward any archetype yet. Rate more titles to see it." : "Their scores do not lean toward any archetype yet."}</Text>}
  </View>;
}
