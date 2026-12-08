import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import type { LegalPage } from "../data/legal";
import { LEGAL_TEXT } from "../data/legal-text";

/** Terms of Use and Privacy Policy, shipped with the app (data/legal-text.ts): readable offline, no website needed. */
export function LegalViewer({ page, onClose }: { page: LegalPage | null; onClose: () => void }) {
  const { c, s } = useUI();
  const doc = page ? LEGAL_TEXT[page] : null;
  return <Modal visible={page != null} animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <View style={{ minHeight: 54, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 6 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ width: 42, height: 48, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={24} /></Pressable>
          <Text accessibilityRole="header" style={[s.title, { flex: 1, fontSize: 20 }]}>{doc?.title ?? ""}</Text>
        </View>
        {doc && <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: 48, gap: 18, maxWidth: 680, width: "100%", alignSelf: "center" }}>
          <Text style={s.small}>Last updated {doc.updated}</Text>
          {doc.sections.map((section) => <View key={section.heading} style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={s.sectionTitle}>{section.heading}</Text>
            {section.paragraphs.map((paragraph) => <Text key={paragraph} style={[s.body, { color: c.text }]}>{paragraph}</Text>)}
          </View>)}
        </ScrollView>}
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}
