import { useStrings } from "../data/languages";
import type { Ref } from "react";
import { Text, View } from "react-native";
import { BestoWash, lift } from "../design/besto-wash";
import { heavy } from "../design/fonts";
import { FAMILY_BY_ID, type BestoProfile } from "../data/besto-type";
import { TypeRadar, familyColor } from "./besto-type-card";
import { Wordmark } from "./wordmark";
import { ARCHETYPE_TINT, ArchetypePair } from "./archetype-art";

const INK = "#0B0B0D";
const MUTED = "#C8CAD2";

/**
 * The Besto Type as a 9:16 image to post: the character pair over its grainy wash (held still, since it is
 * captured), the centered type title and blurb, and a high-contrast taste radar. Drawn at 360 × 640 and captured
 * at 1080 × 1920. Nothing in it loads over the network, so it is complete the moment it lays out.
 */
export function BestoTypeShareCard({ profile, captureRef, who = "MY BESTO TYPE" }: { profile: BestoProfile; captureRef?: Ref<View>; who?: string }) {
  const t = useStrings();
  const type = profile.overall;
  const color = familyColor(type.primary);
  const bright = lift(color, 0.32);
  const family = FAMILY_BY_ID[type.primary.family].name;

  return <View ref={captureRef} collapsable={false} style={{ width: 360, height: 640, backgroundColor: INK, overflow: "hidden", paddingHorizontal: 24, paddingTop: 24, paddingBottom: 22 }}>
    <BestoWash first={color} second={ARCHETYPE_TINT[type.secondary.id]} shape="tall" strength={0.82} still />
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <Text allowFontScaling={false} style={{ color: bright, fontSize: 10.5, fontWeight: "800", letterSpacing: 1.5 }}>{t(who)}</Text>
      <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: "#0B0B0DA6", borderWidth: 1, borderColor: `${bright}55` }}>
        <Text allowFontScaling={false} style={{ color: bright, fontSize: 10, fontWeight: "800", letterSpacing: 0.4 }}>{t(family)}</Text>
      </View>
    </View>
    <View style={{ alignItems: "center", marginTop: 4 }}>
      <ArchetypePair primary={type.primary.id} secondary={type.secondary.id} width={276} style={{ marginBottom: -22 }} />
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: "#FFFFFF", fontSize: 33, lineHeight: 37, letterSpacing: -0.6, textAlign: "center", ...heavy() }}>{t(type.primary.name)}</Text>
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: MUTED, fontSize: 20, lineHeight: 24, letterSpacing: -0.3, textAlign: "center", marginTop: 2, ...heavy() }}>× {t(type.secondary.short)}</Text>
      <Text allowFontScaling={false} numberOfLines={2} adjustsFontSizeToFit style={{ color: "#E4E5EA", fontSize: 12.5, lineHeight: 17.5, textAlign: "center", marginTop: 6, maxWidth: 296 }}>{t(type.primary.blurb)}</Text>
    </View>
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", marginTop: 8 }}>
      <View style={{ backgroundColor: "#0B0B0DB0", borderRadius: 999, padding: 10, borderWidth: 1, borderColor: "#FFFFFF18" }}>
        <TypeRadar axes={type.axes} color={bright} size={196} overArtwork />
      </View>
    </View>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#FFFFFF20" }}>
      <Wordmark color="#FFFFFF" size={14} />
      <Text allowFontScaling={false} style={{ color: MUTED, fontSize: 11, fontWeight: "600" }}>{t("Find yours, free with AniList")}</Text>
    </View>
  </View>;
}
