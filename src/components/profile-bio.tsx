import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { raised, useUI } from "../design/ui";
import { AniListText } from "./anilist-text";

/** Taller than this, a bio opens folded with Read More. */
const ABOUT_FOLD = 420;

/**
 * The member's AniList bio ("About"), drawn the way their AniList profile draws it: centred blocks, picture rows,
 * linked pictures, headings and spoilers. Bios are edited on AniList; Besto Friendo only shows them.
 */
export function ProfileBio({ source, own }: { source: string; own: boolean }) {
  const { c, s } = useUI();
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(0);
  const folds = height > ABOUT_FOLD;
  return <View style={{ gap: 10 }}>
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { flex: 1 }]}>About</Text>
      {own && <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL("https://anilist.co/settings").catch(() => undefined); }} hitSlop={8}><Text style={s.link}>Edit on AniList</Text></Pressable>}
    </View>
    <View style={{ borderRadius: 16, ...raised(c), padding: 14, gap: 8 }}>
      {/* Measure one unconstrained copy. Only the clipping frame changes height when folded. */}
      <View collapsable={false} style={{ height: open ? height : Math.min(height, ABOUT_FOLD), overflow: "hidden" }}>
        <View style={{ position: "absolute", top: 0, left: 0, right: 0 }} onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
          <AniListText source={source} style={[s.body, { color: c.text, fontSize: 14, lineHeight: 20 }]} />
        </View>
      </View>
      {folds && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={open ? "Fold the bio" : "Read the whole bio"} onPress={() => setOpen(!open)} hitSlop={6}><Text style={s.link}>{open ? "Show Less" : "Read More"}</Text></Pressable>}
    </View>
  </View>;
}
