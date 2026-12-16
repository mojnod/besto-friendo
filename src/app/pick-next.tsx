import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useStrings } from "../data/languages";
import { useLibraryData } from "../data/app-data";
import type { Anime, MediaKind } from "../data/anime";
import { kindOf, wordsFor } from "../data/media-words";
import { pickPool, poolGenres, smartPicks, surprisePick, type PickSource, type SmartPick } from "../data/pick-next";
import { displayScore, spokenScore, useScoreFormat } from "../data/score-format";
import { cacheAnimePreview } from "../data/anime-detail";
import { haptic } from "../design/haptics";
import { Icon, useUI } from "../design/ui";
import { ScreenHeader } from "../components/screen-header";
import { KindSwitch } from "../components/kind-switch";
import { CoverImage } from "../components/cover-image";
import { usePosterQuickAction } from "../components/poster-quick-actions";

const RECENT_LIMIT = 8;
type Result = { mode: "surprise"; anime: Anime } | { mode: "smart"; index: number };

/**
 * Pick Next (pick-next.ts): narrow the watchlist by genre, then let Surprise Me choose at random, or Smart Pick choose
 * what you would probably rate highest. Everything is worked out on the phone from the library already loaded.
 */
export default function PickNext() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const format = useScoreFormat();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<MediaKind>(params.kind === "manga" ? "manga" : "anime");
  const words = wordsFor(kind);
  const { library, libraryUserId, libraryLoading } = useLibraryData();
  const openQuickAction = usePosterQuickAction();
  const [genres, setGenres] = useState<ReadonlySet<string>>(() => new Set());
  const [sources, setSources] = useState<readonly PickSource[]>(["planned"]);
  const [result, setResult] = useState<Result | null>(null);
  // The last few surprises, so Surprise Me does not repeat itself.
  const [recent, setRecent] = useState<number[]>([]);

  const unfiltered = useMemo(() => pickPool(library, kind, [], sources), [library, kind, sources]);
  const genreCounts = useMemo(() => poolGenres(unfiltered), [unfiltered]);
  const pool = useMemo(() => pickPool(library, kind, [...genres], sources), [library, kind, genres, sources]);
  // Ranked only when asked for, and again only when the pool or the ratings change.
  const [smartAsked, setSmartAsked] = useState(false);
  const ranked = useMemo<SmartPick[]>(() => smartAsked ? smartPicks(pool, library.filter((anime) => kindOf(anime) === kind)) : [], [smartAsked, pool, library, kind]);

  // The list can shrink under a pick (Start Watching moves the title off it), so the index wraps.
  const smartIndex = result?.mode === "smart" && ranked.length ? result.index % ranked.length : -1;
  const reset = () => { setResult(null); setSmartAsked(false); setRecent([]); };
  const toggleGenre = (genre: string) => { setGenres((current) => { const next = new Set(current); if (next.has(genre)) next.delete(genre); else next.add(genre); return next; }); reset(); };
  const toggleSource = (source: PickSource) => { setSources((current) => current.includes(source) ? current.length > 1 ? current.filter((value) => value !== source) : current : [...current, source]); reset(); };

  function surprise() {
    const anime = surprisePick(pool, recent);
    if (!anime) return;
    setRecent([...recent, anime.id].slice(-Math.min(RECENT_LIMIT, Math.max(1, pool.length - 1))));
    haptic("confirm");
    setResult({ mode: "surprise", anime });
  }
  function smart() {
    haptic("confirm");
    setSmartAsked(true);
    setResult((current) => current?.mode === "smart" ? { mode: "smart", index: (current.index + 1) % Math.max(1, pool.length) } : { mode: "smart", index: 0 });
  }
  const picked: { anime: Anime; predicted: number | null } | null = result?.mode === "surprise" ? { anime: result.anime, predicted: null }
    : smartIndex >= 0 ? { anime: ranked[smartIndex].anime, predicted: ranked[smartIndex].predicted } : null;
  const open = (anime: Anime) => { cacheAnimePreview(anime); router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } }); };

  const chip = (label: string, selected: boolean, onPress: () => void, count?: number) => <Pressable key={label} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} accessibilityLabel={count != null ? `${label}, ${count}` : label} onPress={onPress}
    style={({ pressed }) => ({ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, borderRadius: 18, backgroundColor: selected ? c.accentSoft : c.surface, borderWidth: 1, borderColor: selected ? c.accent : "transparent", opacity: pressed ? 0.7 : 1 })}>
    <Text style={{ color: selected ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>{label}</Text>
    {count != null && <Text style={{ color: c.muted, fontSize: 12, fontVariant: ["tabular-nums"] }}>{count}</Text>}
  </Pressable>;

  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={["top"]}>
    <Stack.Screen options={{ headerShown: false }} />
    <ScreenHeader title={kind === "manga" ? "What to Read Next" : "What to Watch Next"} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 40 + insets.bottom, gap: 16, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      <KindSwitch value={kind} onChange={(next) => { setKind(next); setGenres(new Set()); reset(); }} />
      {!libraryUserId && !libraryLoading ? <Text style={s.body}>{t("Sign in with AniList to pick from your watchlist.")}</Text> : <>
        <View style={{ gap: 8 }}>
          <Text style={s.cardTitle}>{t("Pick from")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {chip(t(words.planned), sources.includes("planned"), () => toggleSource("planned"))}
            {chip(t("On hold"), sources.includes("on_hold"), () => toggleSource("on_hold"))}
          </View>
        </View>
        {genreCounts.length > 0 && <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Text style={[s.cardTitle, { flex: 1 }]}>{t("Genres")}</Text>
            {genres.size > 0 && <Pressable accessibilityRole="button" onPress={() => { setGenres(new Set()); reset(); }} hitSlop={8}><Text style={s.link}>{t("Clear")}</Text></Pressable>}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {genreCounts.map(({ genre, count }) => chip(genre, genres.has(genre), () => toggleGenre(genre), count))}
          </View>
        </View>}
        <Text accessibilityLiveRegion="polite" style={s.small}>{pool.length
          ? t(pool.length === 1 ? "1 title to choose from" : "{n} titles to choose from").replace("{n}", pool.length.toLocaleString())
          : unfiltered.length ? t("Nothing on your list matches these genres.") : t(kind === "manga" ? "Add manga to Plan to Read to pick from them here." : "Add shows to Plan to Watch to pick from them here.")}</Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Pressable accessibilityRole="button" accessibilityHint="Picks a random title from the list above" disabled={!pool.length} onPress={surprise}
            style={({ pressed }) => ({ flex: 1, minHeight: 52, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: c.accentFill ?? c.accent, opacity: !pool.length ? 0.4 : pressed ? 0.75 : 1 })}>
            <Icon name="gift-outline" size={18} color={c.accentText} />
            <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "800" }}>{t("Surprise Me")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityHint="Picks the title you would probably rate highest, from your ratings" disabled={!pool.length} onPress={smart}
            style={({ pressed }) => ({ flex: 1, minHeight: 52, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: c.accentSoft, opacity: !pool.length ? 0.4 : pressed ? 0.75 : 1 })}>
            <Icon name="sparkles-outline" size={18} color={c.accent} />
            <Text style={{ color: c.accent, fontSize: 15, fontWeight: "800" }}>{t(result?.mode === "smart" ? "Next Smart Pick" : "Smart Pick")}</Text>
          </Pressable>
        </View>
        {picked && <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: 14, padding: 14, borderRadius: 18, backgroundColor: c.surface }}>
          <Pressable accessibilityRole="link" accessibilityLabel={`Open ${picked.anime.title}`} onPress={() => open(picked.anime)} style={{ width: 104, height: 148, borderRadius: 12, overflow: "hidden", backgroundColor: c.background }}>
            {picked.anime.cover ? <CoverImage uri={picked.anime.cover} width={104} style={{ width: "100%", height: "100%" }} /> : null}
          </Pressable>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>{result?.mode === "smart" ? `${t("Smart Pick")} #${smartIndex + 1}` : t("Surprise!")}</Text>
            <Text numberOfLines={3} style={[s.cardTitle, { fontSize: 18, lineHeight: 23 }]}>{picked.anime.title}</Text>
            <Text numberOfLines={2} style={s.small}>{[picked.anime.year, picked.anime.episodes ? `${picked.anime.episodes} ${kind === "manga" ? "ch" : "eps"}` : null, picked.anime.genres.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}</Text>
            {picked.predicted != null ? <Text accessibilityLabel={`Predicted for you: ${spokenScore(picked.predicted, format)}`} style={[s.small, { color: c.text }]}>{t("Predicted for you")} <Text style={{ color: c.accent, fontWeight: "900" }}>{displayScore(picked.predicted, format)}</Text></Text>
              : picked.anime.community > 0 ? <Text style={s.small}>{t("AniList score")} {picked.anime.community.toFixed(1)}</Text> : null}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
              <Pressable accessibilityRole="button" onPress={() => { if (openQuickAction) openQuickAction(picked.anime); else open(picked.anime); }} style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, justifyContent: "center", backgroundColor: c.accentFill ?? c.accent, opacity: pressed ? 0.75 : 1 })}>
                <Text style={{ color: c.accentText, fontSize: 13, fontWeight: "800" }}>{t(kind === "manga" ? "Start Reading" : "Start Watching")}</Text>
              </Pressable>
              {result?.mode === "surprise" && pool.length > 1 && <Pressable accessibilityRole="button" onPress={surprise} style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 12, borderRadius: 19, justifyContent: "center", backgroundColor: c.background, opacity: pressed ? 0.75 : 1 })}>
                <Text style={{ color: c.text, fontSize: 13, fontWeight: "800" }}>{t("Pick Again")}</Text>
              </Pressable>}
            </View>
          </View>
        </View>}
        {result?.mode === "smart" && ranked.length > 1 && <View style={{ gap: 6 }}>
          <Text style={s.cardTitle}>{t("Best fits for you")}</Text>
          {ranked.slice(0, 5).map((entry, index) => <Pressable key={entry.anime.id} accessibilityRole="button" accessibilityState={{ selected: index === smartIndex }} onPress={() => setResult({ mode: "smart", index })}
            style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, borderRadius: 12, backgroundColor: index === smartIndex ? c.accentSoft : "transparent", opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ width: 18, color: c.muted, fontWeight: "800" }}>{index + 1}</Text>
            <Text numberOfLines={1} style={[s.body, { flex: 1, color: c.text }]}>{entry.anime.title}</Text>
            <Text style={{ color: entry.predicted != null ? c.accent : c.muted, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{entry.predicted != null ? displayScore(entry.predicted, format) : entry.anime.community > 0 ? entry.anime.community.toFixed(1) : "—"}</Text>
          </Pressable>)}
          <Text style={[s.small, { fontSize: 12 }]}>{t("Accent scores are predicted from your own ratings; gray ones are AniList's, for titles with too little to go on.")}</Text>
        </View>}
      </>}
    </ScrollView>
  </SafeAreaView>;
}
