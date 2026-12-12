import { useCallback, useState } from "react";
import { Alert, Linking, Pressable, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { setPersonFavourite } from "../../data/anilist/library";
import { fetchStudio, notePersonFavouriteChanged, peekStudio } from "../../data/anilist/people";
import { messageOf } from "../../data/error-message";
import { currentUserId } from "../../data/session";
import { usePersonPage, AppearanceGrid, PersonScreen } from "../../components/person-screen";
import { Icon, useUI } from "../../design/ui";

/** A studio and everything it made, newest first. */
export default function StudioScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  return <StudioDetails key={id} id={id} />;
}

function StudioDetails({ id }: { id: number }) {
  const { c, s } = useUI();
  const signedIn = Boolean(currentUserId());
  const { page, setPage, next, setNext, loading, error, onRetry } = usePersonPage(
    id, peekStudio, fetchStudio, 2,
    "This studio is not on AniList.", "This studio could not be loaded.",
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [favouriteBusy, setFavouriteBusy] = useState(false);
  const more = useCallback(() => {
    if (!page || loadingMore) return;
    setLoadingMore(true);
    fetchStudio(id, next).then((result) => {
      if (result) { setPage((current) => current && ({ ...current, titles: { items: [...current.titles.items, ...result.titles.items.filter((item) => !current.titles.items.some((old) => old.id === item.id))], hasMore: result.titles.hasMore } })); setNext(next + 1); }
    }, () => undefined).finally(() => setLoadingMore(false));
  }, [id, next, page, loadingMore, setNext, setPage]);
  const toggleFavourite = () => {
    if (!page || favouriteBusy) return;
    const targetId = page.id;
    const previous = page.isFavourite;
    const want = !previous;
    const applyFavourite = (value: boolean) => {
      setPage((current) => {
        if (!current || current.id !== targetId || current.isFavourite === value) return current;
        return { ...current, isFavourite: value, favourites: Math.max(0, current.favourites + (value ? 1 : -1)) };
      });
      notePersonFavouriteChanged("studio", targetId, value);
    };
    applyFavourite(want);
    setFavouriteBusy(true);
    setPersonFavourite("studio", targetId, want).then(applyFavourite, (cause: unknown) => {
      applyFavourite(previous);
      Alert.alert("Favourite not saved", messageOf(cause, "AniList did not save that. Try again."));
    }).finally(() => setFavouriteBusy(false));
  };
  return <PersonScreen title="Studio" loading={loading} error={error} onRetry={onRetry}>
    {page && <>
      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={[s.title, { fontSize: 26, lineHeight: 31 }]}>{page.name}</Text>
        <Text style={s.small}>{page.animation ? "Animation studio" : "Producer"}{!signedIn && page.favourites > 0 ? ` · ${page.favourites.toLocaleString()} favourites` : ""}</Text>
        {signedIn && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: page.isFavourite, busy: favouriteBusy }}
            accessibilityLabel={page.isFavourite ? `Remove ${page.name} from favourites` : `Add ${page.name} to favourites`}
            onPress={toggleFavourite}
            hitSlop={6}
            style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: page.isFavourite ? "rgba(232,93,117,0.16)" : c.surface }}
          >
            <Icon name={page.isFavourite ? "heart" : "heart-outline"} size={16} color={page.isFavourite ? "#E85D75" : c.text} />
            <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{page.favourites > 0 ? page.favourites.toLocaleString() : "Favourite"}</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(page.siteUrl).catch(() => undefined); }} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5 }}><Text style={s.link}>Open on AniList</Text><Icon name="open-outline" size={14} color={c.link ?? c.accent} /></Pressable>
      </View>
      <AppearanceGrid title="Titles" items={page.titles.items.map((anime) => ({ anime, role: [anime.type, anime.year].filter(Boolean).join(" · "), with: [] }))} hasMore={page.titles.hasMore} loadingMore={loadingMore} onMore={more} empty="AniList lists no titles for this studio." />
    </>}
  </PersonScreen>;
}
