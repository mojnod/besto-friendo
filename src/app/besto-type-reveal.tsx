import { useStrings } from "../data/languages";
import { useEffect, useState } from "react";
import { Animated, Easing, Platform, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Button, useUI } from "../design/ui";
import { useReducedMotion } from "../design/motion";
import { maybeAskForReview } from "../data/review-prompt";
import { markPersonaRevealShown } from "../data/persona-progress";
import { currentUserId } from "../data/session";
import { BESTO_TYPE_MIN_TITLES, FAMILY_BY_ID, useBestoProfile } from "../data/besto-type";
import { ArchetypeBars, TraitChips, TypeRadar, familyColor } from "../components/besto-type-card";
import { LoadingSpinner } from "../components/loading-spinner";
import { ARCHETYPE_TINT, ArchetypePair, useArtReady } from "../components/archetype-art";
import { BestoWash } from "../design/besto-wash";
import { heavy } from "../design/fonts";

/** Shown once, when the member's list first has enough in it for a Besto Type. */
export default function BestoTypeReveal() {
  const t = useStrings();
  const { c, s } = useUI();
  const reduced = useReducedMotion();
  const profile = useBestoProfile(currentUserId(), true);
  const [reveal] = useState(() => new Animated.Value(0));
  const [artReady, markArtReady] = useArtReady(profile ? `${profile.overall.primary.id}:${profile.overall.secondary.id}` : "");
  const pairWidth = Math.min(useWindowDimensions().width, 620) - 44;
  useEffect(() => { markPersonaRevealShown(); }, []);
  useEffect(() => {
    // The reveal waits for both characters, so the type never appears without them.
    if (!profile || !artReady) return;
    if (reduced) { reveal.setValue(1); return; }
    const animation = Animated.timing(reveal, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web" });
    animation.start();
    return () => animation.stop();
  }, [profile, artReady, reduced, reveal]);
  const close = () => { router.back(); void maybeAskForReview(); };

  if (profile === undefined) return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}><LoadingSpinner label={t("Working out your type…")} /></SafeAreaView>;
  if (!profile || profile.overall.confidence === "none") return <SafeAreaView style={{ flex: 1, backgroundColor: c.background, padding: 20, gap: 12 }}><Text style={s.sectionTitle}>{t("Almost there")}</Text><Text style={s.body}>{t("Rate {n} anime or manga on AniList. Your type appears automatically.").replace("{n}", String(BESTO_TYPE_MIN_TITLES))}</Text><Button title={t("Close")} onPress={close} /></SafeAreaView>;
  const type = profile.overall;
  const color = familyColor(type.primary);
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
    <BestoWash first={color} second={ARCHETYPE_TINT[type.secondary.id]} shape="tall" />
    <ScrollView contentContainerStyle={{ padding: 22, gap: 20, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      <Text style={[s.meta, { color, textAlign: "center", marginTop: 12 }]}>{t("Your Besto Type").toUpperCase()}</Text>
      <Animated.View style={{ gap: 8, alignItems: "center", opacity: reveal, transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}>
        <ArchetypePair primary={type.primary.id} secondary={type.secondary.id} width={pairWidth} onReady={markArtReady} style={{ marginBottom: -Math.round(pairWidth * 0.06) }} />
        <Text accessibilityRole="header" style={[s.title, { fontSize: 34, lineHeight: 40, textAlign: "center" }, heavy()]}>{t(profile.overall.primary.name)} × {t(profile.overall.secondary.short)}</Text>
        <Text style={[s.small, { color, fontWeight: "800" }]}>{t(FAMILY_BY_ID[type.primary.family].name)}</Text>
        <Text style={[s.body, { textAlign: "center" }]}>{t(type.primary.blurb)}</Text>
      </Animated.View>
      <TypeRadar axes={type.axes} color={color} size={260} />
      <ArchetypeBars type={type} limit={5} glass />
      <TraitChips traits={profile.traits} />
      <View style={{ gap: 10 }}>
        <Button title={t("See the Full Breakdown")} glass onPress={() => router.replace("/besto-type" as never)} />
        <Button title={t("Close")} secondary glass onPress={close} />
      </View>
    </ScrollView>
  </SafeAreaView>;
}
