import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "../components/screen-header";
import { LanguagePicker } from "../components/language-picker";
import { InlineSpinner } from "../components/loading-spinner";
import { setLanguages, uiLanguages, useLanguages, useStrings } from "../data/languages";
import type { Locale } from "../data/strings";
import { languageName, translator } from "../data/translation";
import { useUI } from "../design/ui";

const toggles = [
  ["show", "Show translation button"], ["posts", "Automatically translate posts"],
  ["descriptions", "Automatically translate descriptions"], ["wifi", "Download models over Wi-Fi only"],
] as const;
export default function TranslationSettings() {
  const { c, s } = useUI();
  const prefs = useLanguages();
  const t = useStrings();
  const [installed, setInstalled] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const refresh = useCallback(async (remove?: string) => {
    if (!translator) return;
    setBusy(true);
    setError(false);
    try {
      if (remove) await translator.remove(remove);
      setInstalled((await translator.installed()).filter(code => code !== "en"));
    } catch { setError(true); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => {
    let active = true;
    void translator?.installed().then(codes => { if (active) setInstalled(codes.filter(code => code !== "en")); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);
  const row = { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 } as const;
  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title={t("Translation")} />
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 80, gap: 8 }}>
      <View style={row}><Text style={[s.body, { flex: 1 }]}>{t("App language")}</Text>
        <LanguagePicker label="App language" value={prefs.locale} codes={uiLanguages} onChange={locale => setLanguages({ locale: locale as Locale })} /></View>
      {!translator ? <Text style={s.small}>{t("Update the app to use translation.")}</Text> : <>
        <View style={row}><Text style={[s.body, { flex: 1 }]}>{t("Translate into")}</Text>
          <LanguagePicker label="Translate into" value={prefs.target} onChange={target => setLanguages({ target })} /></View>
        {toggles.map(([key, label]) => <View style={row} key={key}>
          <Text style={[s.body, { flex: 1 }]}>{t(label)}</Text>
          <Switch accessibilityLabel={t(label)} value={prefs[key]} onValueChange={value => setLanguages({ [key]: value })} trackColor={{ false: c.border, true: c.accent }} />
        </View>)}
        <Text style={s.small}>{t("Models download on first use, about 30 MB each. Translation works offline afterwards.")}</Text>
        <Text style={[s.sectionTitle, { marginTop: 16 }]}>{t("Downloaded languages")}</Text>
        {busy ? <InlineSpinner /> : error ? <Text onPress={() => void refresh()} style={s.link}>{t("Translation unavailable. Try again.")}</Text>
          : !installed.length ? <Text style={s.small}>{t("No downloaded languages")}</Text>
          : installed.map(code => <View key={code} style={row}>
            <Text style={[s.body, { flex: 1 }]}>{languageName(code, prefs.locale)}</Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void refresh(code)}><Text style={s.link}>{t("Remove")}</Text></Pressable>
          </View>)}
        <Text style={[s.small, { marginTop: 18 }]}>{t("Google Translate runs on this device. ML Kit sends usage and diagnostic metrics, including language codes, to Google.")}</Text>
        <Text accessibilityRole="link" onPress={() => void Linking.openURL("https://cloud.google.com/translate")} style={s.link}>Google Translate</Text>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
