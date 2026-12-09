import type { Ref } from "react";
import { Text, View } from "react-native";
import { BestoWash } from "../design/besto-wash";
import { heavy } from "../design/fonts";
import { FAMILY_BY_ID, type BestoProfile } from "../data/besto-type";
import { ArchetypeBars, TypeRadar, familyColor } from "./besto-type-card";
import { Wordmark } from "./wordmark";
import { ARCHETYPE_TINT } from "./archetype-art";

const INK = "#0B0B0D";
const MUTED = "#B4B7BF";

/**
 * The Besto Type as a 9:16 image to post: the type in the house display face over its own moving light (held still,
 * since it is captured), the taste radar and the three strongest archetypes. Drawn at 360 × 640 and captured at
 * 1080 × 1920. Nothing in it loads over the network, so it is complete the moment it lays out.
 */
export function BestoTypeShareCard({ profile, captureRef, who = "MY BESTO TYPE" }: { profile: BestoProfile; captureRef?: Ref<View>; who?: string }) {
  const type = profile.overall;
  const color = familyColor(type.primary);
  return <View ref={captureRef} collapsable={false} style={{ width: 360, height: 640, backgroundColor: INK, overflow: "hidden", paddingHorizontal: 26, paddingTop: 34, paddingBottom: 26 }}>
    <BestoWash first={color} second={ARCHETYPE_TINT[type.secondary.id]} shape="tall" still />
    <Text style={{ color, fontSize: 11, fontWeight: "800", letterSpacing: 1.6 }}>{who}</Text>
    <Text style={{ color: "#FFFFFF", fontSize: 36, lineHeight: 40, letterSpacing: -0.6, marginTop: 10, ...heavy() }}>{type.primary.name}</Text>
    <Text style={{ color: "#FFFFFF", fontSize: 36, lineHeight: 40, letterSpacing: -0.6, ...heavy() }}><Text style={{ color: MUTED }}>× </Text>{type.secondary.short}</Text>
    <Text style={{ color, fontSize: 13, fontWeight: "800", marginTop: 8 }}>{FAMILY_BY_ID[type.primary.family].name}</Text>
    <Text style={{ color: "#E4E5EA", fontSize: 14, lineHeight: 20, marginTop: 6 }}>{type.primary.blurb}</Text>
    <View style={{ flex: 1, justifyContent: "center" }}><TypeRadar axes={type.axes} color={color} size={236} /></View>
    <ArchetypeBars type={type} limit={3} glass />
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22 }}>
      <Wordmark color="#FFFFFF" size={15} />
      <Text style={{ color: MUTED, fontSize: 11 }}>Find yours, free with AniList</Text>
    </View>
  </View>;
}
