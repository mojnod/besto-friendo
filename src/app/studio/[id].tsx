import { useCallback, useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { fetchStudio, peekStudio, type StudioPage } from "../../data/anilist/people";
import { messageOf } from "../../data/error-message";
import { AppearanceGrid, PersonScreen } from "../../components/person-screen";
import { Icon, useUI } from "../../design/ui";

/** A studio and everything it made, newest first. */
export default function StudioScreen() {
  const { c, s } = useUI();
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const [page, setPage] = useState<StudioPage | null>(() => peekStudio(id));
  const [error, setError] = useState<string | null>(null);
  const [next, setNext] = useState(2);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    fetchStudio(id).then((result) => { if (!active) return; if (result) { setPage(result); setNext(2); } else setError("This studio is not on AniList."); },
      (cause) => { if (active) setError(messageOf(cause, "This studio could not be loaded.")); });
    return () => { active = false; };
  }, [id, retry]);
  const more = useCallback(() => {
    if (!page || loadingMore) return;
    setLoadingMore(true);
    fetchStudio(id, next).then((result) => {
      if (result) { setPage((current) => current && ({ ...current, titles: { items: [...current.titles.items, ...result.titles.items.filter((item) => !current.titles.items.some((old) => old.id === item.id))], hasMore: result.titles.hasMore } })); setNext(next + 1); }
    }, () => undefined).finally(() => setLoadingMore(false));
  }, [id, next, page, loadingMore]);
  return <PersonScreen title="Studio" loading={!page && !error} error={page ? null : error} onRetry={() => setRetry((value) => value + 1)}>
    {page && <>
      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={[s.title, { fontSize: 26, lineHeight: 31 }]}>{page.name}</Text>
        <Text style={s.small}>{page.animation ? "Animation studio" : "Producer"}{page.favourites > 0 ? ` · ${page.favourites.toLocaleString()} favourites` : ""}</Text>
        <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(page.siteUrl).catch(() => undefined); }} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5 }}><Text style={s.link}>Open on AniList</Text><Icon name="open-outline" size={14} color={c.link ?? c.accent} /></Pressable>
      </View>
      <AppearanceGrid title="Titles" items={page.titles.items.map((anime) => ({ anime, role: [anime.type, anime.year].filter(Boolean).join(" · "), with: [] }))} hasMore={page.titles.hasMore} loadingMore={loadingMore} onMore={more} empty="AniList lists no titles for this studio." />
    </>}
  </PersonScreen>;
}
