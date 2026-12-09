import { useRef } from "react";
import { ScrollView, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useUI } from "../design/ui";
import { withAlpha } from "../data/chart-colors";
import { ScreenHeader } from "../components/screen-header";
import { ArchetypeArt } from "../components/archetype-art";
import { ARCHETYPES, FAMILIES, TRAITS } from "../data/besto-type";

/** The twelve Besto Type archetypes in their four families, and the fan traits. */
export default function ArchetypesScreen() {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const scroll = useRef<ScrollView>(null);
  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <Stack.Screen options={{ headerShown: false }} />
    <ScreenHeader title="The 12 Archetypes" backLabel="Go back" />
    <ScrollView ref={scroll} contentContainerStyle={{ padding: 20, gap: 26, paddingBottom: 30 + insets.bottom, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      <Text style={s.body}>Every fan is a mix of all twelve. Your Besto Type is the archetype you lean towards most, with your second strongest beside it.</Text>
      {FAMILIES.map((family) => <View key={family.id} style={{ gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Text accessibilityRole="header" style={[s.sectionTitle, { color: family.color }]}>{family.name}</Text>
          <Text style={s.small}>{family.tagline}</Text>
        </View>
        {ARCHETYPES.filter((archetype) => archetype.family === family.id).map((archetype) => {
          const focused = archetype.id === focus;
          return <View key={archetype.id} onLayout={focused ? (event) => scroll.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 80), animated: false }) : undefined}
            style={{ padding: 14, paddingLeft: 8, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 16, backgroundColor: focused ? withAlpha(family.color, 0.14) : c.surface, borderWidth: 1, borderColor: focused ? family.color : c.border }}>
            <View style={{ width: 84, alignItems: "center" }}><ArchetypeArt id={archetype.id} height={112} /></View>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={[s.cardTitle, { fontSize: 17 }]}>{archetype.name}</Text>
              <Text style={s.small}>{archetype.blurb}</Text>
              <Text style={[s.small, { color: c.text }]}><Text style={{ fontWeight: "800" }}>Loves: </Text>{archetype.loves}</Text>
            </View>
          </View>;
        })}
      </View>)}
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>Fan Traits</Text>
        <Text style={s.small}>Separate from archetypes: these describe how you watch and read, not what you love.</Text>
        {TRAITS.map((trait) => <View key={trait.id} style={{ flexDirection: "row", gap: 10 }}>
          <Text style={[s.small, { width: 140, color: c.text, fontWeight: "800" }]}>{trait.name}</Text>
          <Text style={[s.small, { flex: 1 }]}>{trait.meaning}</Text>
        </View>)}
      </View>
    </ScrollView>
  </SafeAreaView>;
}
