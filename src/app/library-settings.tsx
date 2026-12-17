import { useStrings } from "../data/languages";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useUI } from "../design/ui";
import { loadLibraryColumns, saveLibraryColumns } from "../data/library-preferences";
import { usePagePreference } from "../data/use-page-preference";
import { DEFAULT_LIBRARY_COLUMNS } from "../data/library-layout";
import { defaultSearchPreferences, loadSearchPreferences, saveSearchPreferences } from "../data/search-preferences";
import { ScreenHeader } from "../components/screen-header";
import { SCORE_FORMATS, SCORE_FORMAT_LABELS, useScoreFormat, type ScoreFormat } from "../data/score-format";
import { currentSession, saveScoreFormat } from "../data/session";
import { useLibraryData, useNoticeActions } from "../data/app-data";
import { messageOf } from "../data/error-message";

export default function LibrarySettings() {
  const t = useStrings();
  const { c, s } = useUI();
  const [showRatings, setShowRatings] = usePagePreference("showPosterScores");
  const [showStatuses, setShowStatuses] = usePagePreference("showPosterStatuses");
  const [showUnrated, setShowUnrated] = usePagePreference("showUnratedSection");
  const [hideUnreleased, setHideUnreleased] = usePagePreference("hideUnreleasedPlanned");
  const [columns, setColumns] = useState(DEFAULT_LIBRARY_COLUMNS);
  const [columnsLoaded, setColumnsLoaded] = useState(false);
  const [showSearchTitles, setShowSearchTitles] = useState(defaultSearchPreferences.showTitles);
  const scoreFormat = useScoreFormat();
  const [savingFormat, setSavingFormat] = useState<ScoreFormat | null>(null);
  const { refreshLibrary } = useLibraryData();
  const { showNotice } = useNoticeActions();
  const signedIn = Boolean(currentSession());
  async function changeScoreFormat(format: ScoreFormat) {
    if (format === scoreFormat || savingFormat) return;
    setSavingFormat(format);
    try {
      await saveScoreFormat(format);
      showNotice(`Scoring system: ${SCORE_FORMAT_LABELS[format]}`);
      void refreshLibrary(true);
    } catch (cause) {
      showNotice(messageOf(cause, "Your scoring system could not be changed."));
    } finally {
      setSavingFormat(null);
    }
  }
  useEffect(() => {
    let active = true;
    void loadLibraryColumns().then((value) => { if (active) { setColumns(value); setColumnsLoaded(true); } });
    return () => { active = false; };
  }, []);
  useEffect(() => { void loadSearchPreferences().then((preferences) => setShowSearchTitles(preferences.showTitles)); }, []);
  function updateShowSearchTitles(value: boolean) {
    setShowSearchTitles(value);
    void saveSearchPreferences({ showTitles: value });
  }
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={["top", "bottom"]}>
    <ScreenHeader title={t("Library & Search")} />
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40 }}>
      <View style={{ paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: c.border, gap: 12 }}>
        <Text style={s.cardTitle}>{t("Posters per row")}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Library posters per row" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {[2, 3, 4, 5].map((value) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={`${value} posters per row`} accessibilityState={{ checked: columns === value, disabled: !columnsLoaded }} disabled={!columnsLoaded} onPress={() => { setColumns(value); void saveLibraryColumns(value); }} style={({ pressed }) => ({ minWidth: 56, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: columns === value ? (c.accentFill ?? c.accent) : c.surface, borderWidth: 1, borderColor: columns === value ? c.accent : c.border, opacity: !columnsLoaded ? 0.5 : pressed ? 0.65 : 1 })}>
            <Text style={{ color: columns === value ? c.accentText : c.text, fontWeight: "800", fontSize: 16 }}>{value}</Text>
          </Pressable>)}
        </View>
      </View>
      <View style={{ paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: c.border, gap: 10 }}>
        <View style={{ gap: 4 }}><Text style={s.cardTitle}>{t("Scoring System")}</Text><Text style={s.small}>{t(signedIn ? "How you rate titles, saved to your AniList account. Every rating slider and score follows it, as on anilist.co." : "Sign in with AniList to pick how you rate titles.")}</Text></View>
        <View accessibilityRole="radiogroup" accessibilityLabel="Scoring system" style={{ gap: 6 }}>
          {SCORE_FORMATS.map((format) => {
            const checked = (savingFormat ?? scoreFormat) === format;
            return <Pressable key={format} accessibilityRole="radio" accessibilityState={{ checked, disabled: !signedIn || savingFormat != null }} disabled={!signedIn || savingFormat != null} onPress={() => void changeScoreFormat(format)} style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: checked ? c.accentSoft : c.surface, opacity: !signedIn ? 0.5 : pressed ? 0.7 : 1 })}>
              <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: checked ? c.accent : c.muted, alignItems: "center", justifyContent: "center" }}>{checked && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />}</View>
              <Text style={[s.body, { color: checked ? c.text : c.muted, flex: 1 }]}>{SCORE_FORMAT_LABELS[format]}</Text>
              {savingFormat === format && <Text style={s.small}>{t("Saving…")}</Text>}
            </Pressable>;
          })}
        </View>
      </View>
      <View style={{ minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={{ flex: 1, gap: 4 }}><Text style={s.cardTitle}>{t("Your Score on Posters")}</Text><Text style={s.small}>{t("Show your score in Library, Search and browse grids.")}</Text></View>
        <Switch accessibilityLabel="Show your score on posters" value={showRatings} onValueChange={setShowRatings} trackColor={{ true: c.accent, false: c.border }} />
      </View>
      <View style={{ minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={{ flex: 1, gap: 4 }}><Text style={s.cardTitle}>{t("Your Status on Posters")}</Text><Text style={s.small}>{t("Show Watching, Completed and other personal status labels.")}</Text></View>
        <Switch accessibilityLabel="Show your status on posters" value={showStatuses} onValueChange={setShowStatuses} trackColor={{ true: c.accent, false: c.border }} />
      </View>
      <View style={{ minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={{ flex: 1, gap: 4 }}><Text style={s.cardTitle}>{t("Watched · not rated Section")}</Text><Text style={s.small}>{t("Pin unrated completed titles near the top of your Library for Quick Rate.")}</Text></View>
        <Switch accessibilityLabel="Show Watched · not rated section" value={showUnrated} onValueChange={setShowUnrated} trackColor={{ true: c.accent, false: c.border }} />
      </View>
      <View style={{ minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={{ flex: 1, gap: 4 }}><Text style={s.cardTitle}>{t("Hide Unreleased Plans")}</Text><Text style={s.small}>{t("Leave titles that aren't out yet out of Plan to Watch and Plan to Read.")}</Text></View>
        <Switch accessibilityLabel={t("Hide Unreleased Plans")} value={hideUnreleased} onValueChange={setHideUnreleased} trackColor={{ true: c.accent, false: c.border }} />
      </View>
      <View style={{ minHeight: 76, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={{ flex: 1, gap: 4 }}><Text style={s.cardTitle}>{t("Show Titles in Search")}</Text><Text style={s.small}>{t("Display each title under its poster on the Search page.")}</Text></View>
        <Switch accessibilityLabel="Show titles under posters in search" value={showSearchTitles} onValueChange={updateShowSearchTitles} trackColor={{ true: c.accent, false: c.border }} />
      </View>
    </ScrollView>
  </SafeAreaView>;
}
