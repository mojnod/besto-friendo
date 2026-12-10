import { useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, Poster, useUI } from "../design/ui";
import { useLibraryData, useCatalogData, useNoticeActions } from "../data/app-data";
import { loadQuickLogLibrary, quickLogSession } from "../data/quick-log";
import { signInWithAniList } from "../data/auth";
import { loadAnimeDetail } from "../data/title-page-cache";
import { loadCustomLists, saveCustomLists, type CustomListState } from "../data/custom-lists";
import { messageOf } from "../data/error-message";
import { InlineSpinner, LoadingSpinner } from "../components/loading-spinner";
import { ScreenHeader } from "../components/screen-header";

/** Puts a title in the member's AniList custom lists (set up in AniList's list settings). */
export default function AddAnimeToList() {
  const { c, s } = useUI();
  const { id: idParam } = useLocalSearchParams<{ id?: string }>();
  const animeId = Number(idParam);
  const { library } = useLibraryData();
  const { catalog } = useCatalogData();
  const { showNotice } = useNoticeActions();
  const [anime, setAnime] = useState(() => [...library, ...catalog].find((item) => item.id === animeId) ?? null);
  const [userId, setUserId] = useState<string | null>(null);
  const [state, setState] = useState<CustomListState | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingList, setSavingList] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const kind = anime?.kind === "manga" ? "manga" : "anime";

  useEffect(() => {
    let active = true;
    void (async () => {
      const [sessionId, detail] = await Promise.all([quickLogSession(), anime ? Promise.resolve(null) : loadAnimeDetail(animeId)]);
      if (!active) return;
      setUserId(sessionId);
      const title = anime ?? detail?.anime ?? null;
      if (!anime && title) setAnime(title);
      if (sessionId) {
        const next = await loadCustomLists(animeId, title?.kind === "manga" ? "manga" : "anime");
        if (active) setState(next);
      }
    })().catch((cause: unknown) => { if (active) setError(messageOf(cause, "Could not load your lists.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [anime, animeId, attempt]);

  async function toggle(name: string) {
    if (!state || savingList) return;
    const isIn = state.enabled.includes(name);
    const enabled = isIn ? state.enabled.filter((item) => item !== name) : [...state.enabled, name];
    setSavingList(name); setError("");
    try {
      await saveCustomLists(animeId, enabled, state.onList);
      // A title added as Planning shows in the library once it is read again.
      if (!state.onList && userId) void loadQuickLogLibrary(userId, { persist: true, force: true }).catch(() => undefined);
      setState({ ...state, enabled, onList: true });
      showNotice(isIn ? `Removed from ${name}` : state.onList ? `Added to ${name}` : `Added to ${name} and your Planning list`);
    } catch (cause) { setError(messageOf(cause, "Could not change the list.")); }
    finally { setSavingList(null); }
  }

  async function signIn() {
    setError("");
    if (await signInWithAniList().catch(() => false)) { setLoading(true); setAttempt((value) => value + 1); }
  }

  return <>
    <Stack.Screen options={{ headerShown: false }} />
    <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenHeader title="Add to List" backLabel="Go back" />
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 20, gap: 14 }}>
        {anime && <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, backgroundColor: c.surface }}><Poster anime={anime} /><Text numberOfLines={2} style={[s.cardTitle, { flex: 1 }]}>{anime.title}</Text></View>}
        {!userId && !loading && <View style={{ gap: 10 }}><Text style={s.body}>Sign in with AniList to add titles to your custom lists.</Text><Pressable accessibilityRole="button" onPress={() => void signIn()} style={{ minHeight: 48, borderRadius: 12, backgroundColor: (c.accentFill ?? c.accent), alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.accentText, fontWeight: "800" }}>Sign In with AniList</Text></Pressable></View>}
        {loading && <LoadingSpinner label="Loading your lists" />}
        {!!userId && !loading && state?.names.map((name) => { const isAdded = state.enabled.includes(name); return <Pressable key={name} accessibilityRole="checkbox" accessibilityState={{ checked: isAdded, disabled: Boolean(savingList) }} disabled={Boolean(savingList)} onPress={() => void toggle(name)} style={({ pressed }) => ({ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, borderRadius: 12, backgroundColor: c.surface, opacity: pressed || savingList ? 0.68 : 1 })}><Icon name="list-outline" color={isAdded ? c.accent : c.muted} /><Text style={[s.cardTitle, { flex: 1, color: isAdded ? c.accent : c.text }]}>{name}</Text>{savingList === name ? <InlineSpinner color={c.accent} /> : <Icon name={isAdded ? "checkmark-circle" : "add-circle-outline"} color={isAdded ? c.accent : c.muted} />}</Pressable>; })}
        {!!userId && !loading && state && state.names.length === 0 && <View style={{ gap: 8 }}>
          <Text style={s.body}>You have no {kind} custom lists yet. Make them in your AniList list settings, then come back.</Text>
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL("https://anilist.co/settings/lists").catch(() => undefined)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>Open AniList List Settings</Text></Pressable>
        </View>}
        {!!error && <Text accessibilityRole="alert" style={[s.body, { color: c.accent }]}>{error}</Text>}
      </ScrollView>
    </SafeAreaView>
  </>;
}
