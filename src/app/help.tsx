import { useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, type Href } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { HELP_ANSWERS, searchHelp, type HelpAnswer } from "../data/help";
import { DISCORD_URL, supportMailto } from "../data/legal";
import { ScreenHeader } from "../components/screen-header";

/** Every "How do I…", searchable, grouped by area; each opens in place. */
export default function Help() {
  const { c, s } = useUI();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const results = useMemo(() => searchHelp(query), [query]);
  const groups = useMemo(() => {
    const byCategory = new Map<string, HelpAnswer[]>();
    for (const item of results) byCategory.set(item.category, [...(byCategory.get(item.category) ?? []), item]);
    return [...byCategory];
  }, [results]);

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title="Help" />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: 48, gap: 18, maxWidth: 680, width: "100%", alignSelf: "center" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.surface }}>
        <Icon name="search-outline" size={18} color={c.muted} />
        <TextInput accessibilityLabel="Search help" value={query} onChangeText={setQuery} placeholder={`Search ${HELP_ANSWERS.length} answers`} placeholderTextColor={c.muted} autoCorrect={false} returnKeyType="search" style={{ flex: 1, color: c.text, fontSize: 15 }} />
        {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery("")} hitSlop={8}><Icon name="close-circle" size={18} color={c.muted} /></Pressable>}
      </View>
      {!results.length && <Text style={s.body}>Nothing matches that. Try other words, or ask us below.</Text>}
      {groups.map(([category, items]) => <View key={category} style={{ gap: 2 }}>
        <Text accessibilityRole="header" style={[s.small, { color: c.accent, fontWeight: "800", letterSpacing: 0.8, marginBottom: 4 }]}>{category.toUpperCase()}</Text>
        {items.map((item) => {
          const expanded = open === item.question || (query.trim().length > 0 && results.length <= 3);
          return <Pressable key={item.question} accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpen(open === item.question ? null : item.question)}
            style={({ pressed }) => ({ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border, gap: 6, opacity: pressed ? 0.75 : 1 })}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text style={[s.cardTitle, { flex: 1, fontSize: 15 }]}>{item.question}</Text>
              <Icon name={expanded ? "chevron-up" : "chevron-down"} size={16} color={c.muted} />
            </View>
            {expanded && <Text style={[s.body, { fontSize: 14, lineHeight: 20 }]}>{item.answer}</Text>}
          </Pressable>;
        })}
      </View>)}
      {supportMailto() && <View style={{ gap: 10, padding: 16, borderRadius: 16, backgroundColor: c.surface }}>
        <Text style={s.cardTitle}>Still stuck?</Text>
        <Text style={s.small}>Tell the developer what happened. Besto Friendo is a free project, so replies can take a while.</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(DISCORD_URL).catch(() => undefined)} style={({ pressed }) => ({ flexGrow: 1, minWidth: 130, minHeight: 42, paddingHorizontal: 14, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), opacity: pressed ? 0.8 : 1 })}><Text style={{ color: c.accentText, fontWeight: "800" }}>Join Discord</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(supportMailto("Besto Friendo bug report")!).catch(() => undefined)} style={({ pressed }) => ({ flexGrow: 1, minWidth: 130, minHeight: 42, paddingHorizontal: 14, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.8 : 1 })}><Text style={{ color: c.text, fontWeight: "800" }}>Report a Bug</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(supportMailto()!).catch(() => undefined)} style={({ pressed }) => ({ flexGrow: 1, minWidth: 130, minHeight: 42, paddingHorizontal: 14, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.8 : 1 })}><Text style={{ color: c.text, fontWeight: "800" }}>Contact Support</Text></Pressable>
        </View>
      </View>}
    </ScrollView>
  </SafeAreaView>;
}
