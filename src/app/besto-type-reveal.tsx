import { useEffect, useState } from "react";
import { Animated, Easing, Platform, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Button, useUI } from "../design/ui";
import { useReducedMotion } from "../design/motion";
import { maybeAskForReview } from "../data/review-prompt";
import { markPersonaRevealShown } from "../data/persona-progress";
import { currentUserId } from "../data/session";
import { FAMILY_BY_ID, useBestoProfile } from "../data/besto-type";
import { ArchetypeBars, TraitChips, TypeRadar, familyColor } from "../components/besto-type-card";
import { LoadingSpinner } from "../components/loading-spinner";
import { BestoWash } from "../design/besto-wash";
import { heavy } from "../design/fonts";

/** Shown once, when the member's list first has enough in it for a Besto Type. */
export default function BestoTypeReveal() {
  const { c, s } = useUI();
  const reduced = useReducedMotion();
  const profile = useBestoProfile(currentUserId(), true);
  const [reveal] = useState(() => new Animated.Value(0));
  useEffect(() => { markPersonaRevealShown(); }, []);
  useEffect(() => {
    if (!profile) return;
    if (reduced) { reveal.setValue(1); return; }
    const animation = Animated.timing(reveal, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web" });
    animation.start();
    return () => animation.stop();
  }, [profile, reduced, reveal]);
  const close = () => { router.back(); void maybeAskForReview(); };

  if (profile === undefined) return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}><LoadingSpinner label="Working out your Besto Type" /></SafeAreaView>;
  if (!profile || profile.overall.confidence === "none") return <SafeAreaView style={{ flex: 1, backgroundColor: c.background, padding: 20, gap: 12 }}><Text style={s.sectionTitle}>Almost there</Text><Text style={s.body}>A few more rated or finished titles and your Besto Type appears.</Text><Button title="Close" onPress={close} /></SafeAreaView>;
  const type = profile.overall;
  const color = familyColor(type.primary);
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
    <BestoWash first={color} second={familyColor(type.secondary)} shape="tall" />
    <ScrollView contentContainerStyle={{ padding: 22, gap: 20, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      <Text style={[s.meta, { color, textAlign: "center", marginTop: 12 }]}>YOUR BESTO TYPE</Text>
      <Animated.View style={{ gap: 8, alignItems: "center", opacity: reveal, transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}>
        <Text accessibilityRole="header" style={[s.title, { fontSize: 34, lineHeight: 40, textAlign: "center" }, heavy()]}>{profile.name}</Text>
        <Text style={[s.small, { color, fontWeight: "800" }]}>{FAMILY_BY_ID[type.primary.family].name}</Text>
        <Text style={[s.body, { textAlign: "center" }]}>{type.primary.blurb}</Text>
      </Animated.View>
      <TypeRadar axes={type.axes} color={color} size={260} />
      <ArchetypeBars type={type} limit={5} glass />
      <TraitChips traits={profile.traits} />
      <View style={{ gap: 10 }}>
        <Button title="See the Full Breakdown" glass onPress={() => router.replace("/besto-type" as never)} />
        <Button title="Close" secondary glass onPress={close} />
      </View>
    </ScrollView>
  </SafeAreaView>;
}
