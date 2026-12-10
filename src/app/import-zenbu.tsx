import { useMemo, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { ScreenHeader } from "../components/screen-header";
import { InlineSpinner } from "../components/loading-spinner";
import { useLibraryData } from "../data/app-data";
import { currentUserId } from "../data/session";
import { loadQuickLogLibrary } from "../data/quick-log";
import {
  importZenbuEntries,
  parseZenbuCsv,
  type ZenbuImportProgress,
  type ZenbuImportResult,
} from "../data/zenbu-import";

const WEB_IMPORTER_URL = "https://bestofriendo.com/import";

export default function ImportZenbuScreen() {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { library } = useLibraryData();
  const userId = currentUserId();
  const [csv, setCsv] = useState("");
  const [overwriteExisting, setOverwriteExisting] = useState(true);
  const [importFavorites, setImportFavorites] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ZenbuImportProgress | null>(null);
  const [result, setResult] = useState<ZenbuImportResult | null>(null);
  const [error, setError] = useState("");
  const controllerRef = useRef<AbortController | null>(null);

  const parsed = useMemo(() => {
    const trimmed = csv.trim();
    if (!trimmed) return { data: null, error: "" };
    try {
      const data = parseZenbuCsv(trimmed);
      if (!data.entries.length) return { data: null, error: "No valid rows found in that CSV." };
      return { data, error: "" };
    } catch (cause) {
      return { data: null, error: cause instanceof Error ? cause.message : "Could not read that CSV." };
    }
  }, [csv]);

  const existingMediaIds = useMemo(() => new Set(library.map((item) => item.id)), [library]);
  const existingFavouriteIds = useMemo(() => new Set(library.filter((item) => item.favorite).map((item) => item.id)), [library]);

  async function startImport() {
    if (!userId || !parsed.data || running) return;
    setRunning(true);
    setError("");
    setResult(null);
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const outcome = await importZenbuEntries({
        entries: parsed.data.entries,
        overwriteExisting,
        importFavorites,
        existingMediaIds,
        existingFavouriteIds,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult(outcome);
      if (outcome.imported > 0) {
        void loadQuickLogLibrary(userId, { force: true, persist: true }).catch(() => undefined);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Import failed. Try again in a moment.");
    } finally {
      controllerRef.current = null;
      setRunning(false);
    }
  }

  function cancelImport() {
    controllerRef.current?.abort();
  }

  const ratio = progress && progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title="Import from Zenbu" />
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, paddingBottom: 32 + insets.bottom, gap: 16, maxWidth: 620, width: "100%", alignSelf: "center" }}
    >
      <View style={{ padding: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 6 }}>
        <Text style={[s.cardTitle, { fontSize: 15 }]}>Keep your decimal ratings</Text>
        <Text style={s.small}>
          AniList&apos;s website only imports integer MAL XML files. This importer talks straight to AniList&apos;s API using
          0–100 raw scores, so ratings like 8.5 stay 8.5 and 8.75 becomes 8.8, along with your dates, progress, rewatches, and favourites.
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => { void Linking.openURL(WEB_IMPORTER_URL).catch(() => undefined); }}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, opacity: pressed ? 0.7 : 1 })}
        >
          <Icon name="open-outline" size={15} color={c.accent} />
          <Text style={[s.small, { color: c.accent, fontWeight: "700" }]}>Prefer picking a .csv file? Use bestofriendo.com/import</Text>
        </Pressable>
      </View>

      {!userId ? (
        <View style={{ padding: 16, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
          <Text style={s.body}>Sign in with your AniList account in Settings first to import your list.</Text>
        </View>
      ) : <>
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={s.cardTitle}>Paste Zenbu CSV</Text>
            {!!csv && !running && (
              <Pressable accessibilityRole="button" onPress={() => { setCsv(""); setResult(null); setProgress(null); setError(""); }}>
                <Text style={[s.small, { color: c.accent, fontWeight: "700" }]}>Clear</Text>
              </Pressable>
            )}
          </View>
          <TextInput
            accessibilityLabel="Zenbu CSV text"
            value={csv}
            onChangeText={(value) => { setCsv(value); setResult(null); setError(""); }}
            editable={!running}
            multiline
            placeholder={"mal_id,title,title_english,type,total_episodes,status,score,..."}
            placeholderTextColor={c.muted}
            textAlignVertical="top"
            autoCapitalize="none"
            autoCorrect={false}
            style={{
              minHeight: 130,
              maxHeight: 200,
              padding: 12,
              borderRadius: 12,
              backgroundColor: c.surface,
              borderWidth: 1,
              borderColor: parsed.error ? "#E85D75" : c.border,
              color: c.text,
              fontSize: 12,
              fontFamily: "monospace",
            }}
          />
          {!!parsed.error && <Text accessibilityRole="alert" style={[s.small, { color: "#E85D75" }]}>{parsed.error}</Text>}
        </View>

        {parsed.data && (
          <View style={{ padding: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={s.cardTitle}>Ready to import {parsed.data.stats.total} titles</Text>
              <Text style={s.small}>
                {parsed.data.stats.rated} rated ({parsed.data.stats.decimalRated} with decimals) · {parsed.data.stats.favorites} favourites
              </Text>
            </View>
            <View style={{ gap: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.border }}>
              {parsed.data.entries.slice(0, 4).map((entry) => (
                <View key={`${entry.mediaType}:${entry.malId}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <Text numberOfLines={1} style={[s.small, { flex: 1, color: c.text }]}>{entry.title}</Text>
                  <Text style={[s.small, { fontVariant: ["tabular-nums"] }]}>
                    {entry.score != null ? `${entry.score} → ${(entry.scoreRaw! / 10).toFixed(1)}` : entry.status.toLowerCase()}
                  </Text>
                </View>
              ))}
              {parsed.data.entries.length > 4 && (
                <Text style={[s.small, { fontSize: 11 }]}>…and {parsed.data.entries.length - 4} more</Text>
              )}
            </View>

            <View style={{ gap: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontSize: 14, fontWeight: "700" }]}>Update existing AniList entries</Text>
                  <Text style={s.small}>Turn on to replace integer MAL scores with your decimal ratings</Text>
                </View>
                <Switch value={overwriteExisting} onValueChange={setOverwriteExisting} disabled={running} />
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontSize: 14, fontWeight: "700" }]}>Import favourites</Text>
                  <Text style={s.small}>Adds titles marked favourite without removing existing ones</Text>
                </View>
                <Switch value={importFavorites} onValueChange={setImportFavorites} disabled={running} />
              </View>
            </View>

            {running ? (
              <View style={{ gap: 10, paddingTop: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <InlineSpinner />
                  <Text style={[s.small, { flex: 1, color: c.text, fontWeight: "700" }]}>
                    {progress?.phase === "resolving"
                      ? "Matching MAL IDs on AniList…"
                      : progress?.phase === "favourites"
                        ? `Adding favourites… ${progress.done} / ${progress.total}`
                        : `Importing… ${progress?.done ?? 0} / ${progress?.total ?? parsed.data.stats.total}`}
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}>
                  <View style={{ width: `${Math.round(ratio * 100)}%`, height: 6, backgroundColor: c.accent }} />
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={cancelImport}
                  style={({ pressed }) => ({ minHeight: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}
                >
                  <Text style={[s.body, { fontWeight: "700" }]}>Cancel</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => void startImport()}
                style={({ pressed }) => ({
                  minHeight: 48,
                  borderRadius: 24,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: c.accentFill ?? c.accent,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "800" }}>
                  Import {parsed.data.stats.total} titles to AniList
                </Text>
              </Pressable>
            )}
          </View>
        )}

        {!!error && <Text accessibilityRole="alert" style={[s.small, { color: "#E85D75" }]}>{error}</Text>}

        {result && (
          <View style={{ padding: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, gap: 8 }}>
            <Text style={s.cardTitle}>{result.cancelled ? "Import cancelled" : "Import complete"}</Text>
            <Text style={s.small}>
              Imported: {result.imported} · Skipped: {result.skipped} · Favourites added: {result.favouritesAdded} · Unmatched: {result.unmatched.length} · Failed: {result.failed.length}
            </Text>
            <Text style={s.small}>
              Tip: to see decimal scores on anilist.co, set your Scoring System to 10-Point Decimal or 100-Point in AniList List Settings.
            </Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => { void Linking.openURL("https://anilist.co/settings/lists").catch(() => undefined); }}
              style={{ alignSelf: "flex-start" }}
            >
              <Text style={s.link}>Open AniList List Settings</Text>
            </Pressable>
            {result.unmatched.length > 0 && (
              <View style={{ gap: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.border }}>
                <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>Not matched on AniList ({result.unmatched.length}):</Text>
                {result.unmatched.slice(0, 10).map((entry) => (
                  <Text key={entry.malId} style={s.small}>• {entry.title} (MAL #{entry.malId})</Text>
                ))}
              </View>
            )}
          </View>
        )}
      </>}
    </ScrollView>
  </SafeAreaView>;
}
