import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { COPYRIGHT_EMAIL, copyrightMailto } from "../data/legal";
import { ScreenHeader } from "../components/screen-header";

const NOTICE_PARTS = [
  "Who you are and how to reach you (name, email, and address or phone).",
  "The copyrighted work you say is being infringed.",
  "Where it appears in Besto Friendo: the AniList link to the post, review or profile (use Share on it to copy its link).",
  "A statement that you believe in good faith that the use is not authorized by the copyright owner, its agent or the law.",
  "A statement that the information in your notice is accurate and, under penalty of perjury, that you are the owner or authorized to act for the owner.",
  "Your physical or electronic signature.",
];

/** How to report copyright infringement, and what happens next. */
export default function Copyright() {
  const { c, s } = useUI();
  const mailto = copyrightMailto();
  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title="Copyright & Takedowns" />
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      <Text style={s.body}>Besto Friendo has no servers: posts, reviews, pictures and profiles it shows are hosted by AniList. The fastest way to have something removed is to report it to AniList, which can take it down for everyone.</Text>
      <Text style={s.sectionTitle}>Report to AniList</Text>
      <Text style={s.small}>Open the post, review or profile on anilist.co and use its report option, or contact AniList through anilist.co/terms. AniList decides what stays on its service.</Text>
      {mailto && <>
        <Text style={s.sectionTitle}>Tell the Developer</Text>
        <Text style={s.body}>If something in the app itself (its name, artwork or code) infringes your rights, send a notice that includes:</Text>
        <View style={{ gap: 8 }}>{NOTICE_PARTS.map((part, index) => <View key={part} style={{ flexDirection: "row", gap: 10 }}><Text style={[s.small, { color: c.accent, fontWeight: "800", minWidth: 16 }]}>{index + 1}.</Text><Text style={[s.small, { flex: 1, color: c.text, fontSize: 13, lineHeight: 19 }]}>{part}</Text></View>)}</View>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(mailto).catch(() => undefined)} style={({ pressed }) => ({ minHeight: 52, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: (c.accentFill ?? c.accent), opacity: pressed ? 0.75 : 1 })}>
          <Icon name="mail-outline" size={18} color={c.accentText} /><Text style={{ color: c.accentText, fontWeight: "800", fontSize: 15 }}>Email a Notice</Text>
        </Pressable>
        <Text selectable style={[s.small, { textAlign: "center" }]}>Or write to {COPYRIGHT_EMAIL}</Text>
      </>}
      <Text style={s.small}>Hiding a member from their profile menu hides their posts on this phone only.</Text>
    </ScrollView>
  </SafeAreaView>;
}
