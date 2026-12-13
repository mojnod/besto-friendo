import { useStrings } from "../data/languages";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useUI } from "../design/ui";
import { defaultHomePreferences, homeSectionLabels, loadHomePreferences, saveHomePreferences, type HomePreferences } from "../data/home-preferences";
import { SectionOrderList } from "../components/section-order-list";
import { ScreenHeader } from "../components/screen-header";

export default function HomeSettings() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const [preferences, setPreferences] = useState<HomePreferences>(defaultHomePreferences);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState("");
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    void loadHomePreferences().then((loaded) => { if (active) { setPreferences(loaded); setLoading(false); } });
    return () => { active = false; };
  }, []);
  function update(next: HomePreferences) {
    setPreferences(next);
    setPending((count) => count + 1);
    setError("");
    // Preserve the last edit even if several toggles and drops happen before storage finishes.
    writes.current = writes.current.then(() => saveHomePreferences(next)).catch(() => {
      setError("Could not save your home settings. Please try again.");
    }).finally(() => setPending((count) => count - 1));
  }
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={["top"]}>
    <ScreenHeader title={t("Home Settings")} right={<>
      <View style={{ minHeight: 36, minWidth: 64, paddingHorizontal: 14, borderRadius: 18, alignItems: "center", justifyContent: "center", marginRight: 4, backgroundColor: c.surface }}>
        <Text style={{ color: c.muted, fontSize: 14, fontWeight: "800" }}>{loading ? "Loading…" : pending ? "Saving…" : error ? "Not saved" : "Saved"}</Text>
      </View>
    </>} />
    <SectionOrderList rows={preferences.order.map((key) => ({ key, label: homeSectionLabels[key], shown: preferences.enabled[key] }))}
      disabled={loading} bottomInset={insets.bottom}
      header={<Text style={s.small}>Choose what shows on Today and the order it appears. Changes save automatically.</Text>}
      onReorder={(rows) => update({ ...preferences, order: rows.map((row) => row.key) })}
      onToggle={(key) => update({ ...preferences, enabled: { ...preferences.enabled, [key]: !preferences.enabled[key] } })}
      footer={error ? <Pressable accessibilityRole="button" accessibilityLabel="Retry saving home settings" onPress={() => update(preferences)}><Text accessibilityRole="alert" style={[s.small, { color: c.error }]}>{error} Tap to retry.</Text></Pressable> : null} />
  </SafeAreaView>;
}
