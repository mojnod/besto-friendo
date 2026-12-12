import { useEffect, useState, type ReactNode } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { router, Stack } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { notePersonFavouriteChanged, type Appearance, type PersonLink } from "../data/anilist/people";
import { setPersonFavourite } from "../data/anilist/library";
import { messageOf } from "../data/error-message";
import { currentUserId } from "../data/session";
import type { Anime } from "../data/anime";
import { Icon, useUI } from "../design/ui";
import { usePosterGrid } from "./app-ui";
import { AniListText } from "./anilist-text";
import { CoverImage } from "./cover-image";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { InlineSpinner } from "./loading-spinner";
import { ScreenHeader } from "./screen-header";
import { Entrance } from "../design/motion";

export const openCharacter = (id: number) => router.push({ pathname: "/character/[id]" as never, params: { id: String(id) } } as never);
export const openStaff = (id: number) => router.push({ pathname: "/staff/[id]" as never, params: { id: String(id) } } as never);
export const openStudio = (id: number) => router.push({ pathname: "/studio/[id]" as never, params: { id: String(id) } } as never);
const openTitle = (anime: Anime) => router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } });

/** A route keyed by id starts from its cached first page. Later pages belong to that route's grids. */
export function usePersonPage<Page, Cursor>(
  id: number, peek: (id: number) => Page | null, fetchPage: (id: number) => Promise<Page | null>,
  initialCursor: Cursor, missing: string, failed: string,
) {
  const [page, setPage] = useState(() => peek(id));
  const [error, setError] = useState<string | null>(null);
  const [firstCursor] = useState(() => initialCursor);
  const [next, setNext] = useState(() => firstCursor);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    fetchPage(id).then((result) => {
      if (!active) return;
      if (!result) { setError(missing); return; }
      setPage(result);
      setNext(() => firstCursor);
    }, (cause) => { if (active) setError(messageOf(cause, failed)); });
    return () => { active = false; };
  }, [id, fetchPage, firstCursor, missing, failed, attempt]);
  function retry() {
    setError(null);
    setAttempt((value) => value + 1);
  }
  return { page, setPage, next, setNext, loading: !page && !error, error: page ? null : error, onRetry: retry };
}

/** The frame every character, staff and studio page shares: header, then a loading form, an error, or the page. */
export function PersonScreen({ title, loading, error, onRetry, children }: { title: string; loading: boolean; error: string | null; onRetry: () => void; children: ReactNode }) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  // A page drawn from memory appears as is; one that waited on the network fades in over its skeleton's place.
  const [waited] = useState(loading);
  return <>
    <Stack.Screen options={{ headerShown: false }} />
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenHeader title={title} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 28 + insets.bottom, gap: 22 }}>
        {loading ? <PersonSkeleton /> : error ? <View style={{ gap: 8, paddingTop: 12 }}>
          <Text accessibilityRole="alert" style={s.body}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={onRetry} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>Try Again</Text></Pressable>
        </View> : waited ? <Entrance style={{ gap: 22 }}>{children}</Entrance> : children}
      </ScrollView>
    </SafeAreaView>
  </>;
}

function PersonSkeleton() {
  return <LoadingGroup label="Loading page" style={{ gap: 18 }}>
    <View style={{ flexDirection: "row", gap: 16 }}>
      <SkeletonBlock style={{ width: 120, height: 170, borderRadius: 12 }} />
      <View style={{ flex: 1, gap: 10, paddingTop: 6 }}>
        <SkeletonBlock style={{ width: "80%", height: 22, borderRadius: 6 }} />
        <SkeletonBlock style={{ width: "50%", height: 14, borderRadius: 5 }} />
        <SkeletonBlock style={{ width: "65%", height: 12, borderRadius: 5 }} />
      </View>
    </View>
    <SkeletonBlock style={{ height: 70, borderRadius: 8 }} />
    <SkeletonBlock style={{ width: 120, height: 18, borderRadius: 5 }} />
    <View style={{ flexDirection: "row", gap: 10 }}>{[0, 1, 2].map((index) => <SkeletonBlock key={index} style={{ flex: 1, height: 150, borderRadius: 10 }} />)}</View>
  </LoadingGroup>;
}

/** Picture, names, favourites and facts, side by side as on AniList. */
export function PersonHero({ image, name, nativeName, alternative = [], favourites, facts, favourite }: {
  image: string | null; name: string; nativeName: string | null; alternative?: string[]; favourites: number; facts: { label: string; value: string }[];
  /** Shown when signed in: the heart that adds this person to the member's AniList favourites. */
  favourite?: { kind: "character" | "staff" | "studio"; id: number; isFavourite: boolean };
}) {
  const { c, s } = useUI();
  const signedIn = Boolean(currentUserId());
  const [liked, setLiked] = useState(favourite?.isFavourite ?? false);
  const [busy, setBusy] = useState(false);
  const [base] = useState({ count: favourites, liked: favourite?.isFavourite ?? false });
  const count = base.count + (liked === base.liked ? 0 : liked ? 1 : -1);
  const toggle = () => {
    if (!favourite || busy) return;
    const previous = liked;
    const want = !previous;
    setLiked(want);
    setBusy(true);
    notePersonFavouriteChanged(favourite.kind, favourite.id, want);
    setPersonFavourite(favourite.kind, favourite.id, want).then((actual) => {
      setLiked(actual);
      notePersonFavouriteChanged(favourite.kind, favourite.id, actual);
    }, (cause: unknown) => {
      setLiked(previous);
      notePersonFavouriteChanged(favourite.kind, favourite.id, previous);
      Alert.alert("Favourite not saved", messageOf(cause, "AniList did not save that. Try again."));
    }).finally(() => setBusy(false));
  };
  return <View style={{ flexDirection: "row", gap: 16 }}>
    <View style={{ width: 120, height: 170, borderRadius: 12, overflow: "hidden", backgroundColor: c.surface }}>
      {image && <CoverImage uri={image} width={120} accessibilityLabel={name} style={{ width: "100%", height: "100%" }} />}
    </View>
    <View style={{ flex: 1, gap: 6 }}>
      <Text accessibilityRole="header" style={[s.title, { fontSize: 24, lineHeight: 29 }]}>{name}</Text>
      {!!nativeName && <Text style={[s.small, { fontSize: 14 }]}>{nativeName}</Text>}
      {alternative.length > 0 && <Text numberOfLines={2} style={[s.small, { fontSize: 12 }]}>{alternative.join(", ")}</Text>}
      {favourite && signedIn
        ? <Pressable accessibilityRole="button" accessibilityState={{ selected: liked, busy }} accessibilityLabel={liked ? `Remove ${name} from favourites` : `Add ${name} to favourites`} onPress={toggle} hitSlop={6}
          style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: liked ? "rgba(232,93,117,0.16)" : c.surface }}>
          <Icon name={liked ? "heart" : "heart-outline"} size={16} color={liked ? "#E85D75" : c.text} />
          <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{count > 0 ? count.toLocaleString() : "Favourite"}</Text>
        </Pressable>
        : favourites > 0 && <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Icon name="heart" size={13} color="#E85D75" /><Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{favourites.toLocaleString()}</Text></View>}
      {facts.map((fact) => <Text key={fact.label} style={[s.small, { fontSize: 12 }]}><Text style={{ color: c.text, fontWeight: "700" }}>{fact.label}: </Text>{fact.value}</Text>)}
    </View>
  </View>;
}

/** AniList's description (with its markup and spoilers), cut to a few lines until opened. */
export function PersonAbout({ text, siteUrl }: { text: string; siteUrl: string }) {
  const { c, s } = useUI();
  const [open, setOpen] = useState(false);
  const long = text.length > 320;
  return <View style={{ gap: 6 }}>
    {text ? <View style={!open && long ? { maxHeight: 132, overflow: "hidden" } : undefined}><AniListText source={text} style={[s.body, { color: c.text }]} /></View>
      : <Text style={s.small}>AniList has no description yet.</Text>}
    <View style={{ flexDirection: "row", gap: 18 }}>
      {long && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 40, justifyContent: "center" }}><Text style={s.link}>{open ? "Show less" : "Read more"}</Text></Pressable>}
      <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(siteUrl).catch(() => undefined); }} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 5 }}><Text style={s.link}>Open on AniList</Text><Icon name="open-outline" size={14} color={c.link ?? c.accent} /></Pressable>
    </View>
  </View>;
}

/** Titles as a poster grid, each with its role and the person who goes with it (voice actor or character). */
export function AppearanceGrid({ title, items, hasMore, loadingMore, onMore, onPerson, empty }: {
  title: string; items: Appearance[]; hasMore: boolean; loadingMore: boolean; onMore: () => void; onPerson?: (person: PersonLink) => void; empty: string;
}) {
  const { c, s } = useUI();
  const { width } = usePosterGrid(3);
  return <View style={{ gap: 12 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>
    {!items.length ? <Text style={s.small}>{empty}</Text> : <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {items.map((item) => <View key={item.anime.id} style={{ width, gap: 4 }}>
        <Pressable accessibilityRole="link" accessibilityLabel={`${item.anime.title}${item.role ? `, ${item.role}` : ""}`} onPress={() => openTitle(item.anime)} style={({ pressed }) => ({ gap: 4, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ width, height: width * 1.45, borderRadius: 8, overflow: "hidden", backgroundColor: c.surface }}>
            {item.anime.cover && <CoverImage uri={item.anime.cover} width={width} style={{ width: "100%", height: "100%" }} />}
          </View>
          <Text numberOfLines={2} style={[s.small, { color: c.text, fontWeight: "700", fontSize: 12, lineHeight: 15 }]}>{item.anime.title}</Text>
          {!!item.role && <Text numberOfLines={2} style={[s.small, { fontSize: 11, lineHeight: 14 }]}>{item.role}</Text>}
        </Pressable>
        {onPerson && item.with.slice(0, 2).map((person) => <Pressable key={person.id} accessibilityRole="link" accessibilityLabel={person.name} onPress={() => onPerson(person)} hitSlop={4}>
          <Text numberOfLines={1} style={[s.small, { fontSize: 11, color: c.link ?? c.accent }]}>{person.name}</Text>
        </Pressable>)}
      </View>)}
    </View>}
    {hasMore && <Pressable accessibilityRole="button" accessibilityLabel={`Show more ${title.toLowerCase()}`} accessibilityState={{ busy: loadingMore }} disabled={loadingMore} onPress={onMore}
      style={({ pressed }) => ({ minHeight: 46, borderRadius: 23, backgroundColor: c.surface, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}>
      {loadingMore ? <InlineSpinner /> : <Text style={s.link}>Show more</Text>}
    </Pressable>}
  </View>;
}

/** A row of round portraits (cast or crew) for a title page. */
export function PeopleRail({ title, people }: { title: string; people: { key: string; person: PersonLink; role: string; onPress: () => void; second?: { person: PersonLink; onPress: () => void } }[] }) {
  const { c, s } = useUI();
  if (!people.length) return null;
  return <View style={{ gap: 12 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }} style={{ marginHorizontal: -18 }}>
      <View style={{ width: 4 }} />
      {people.map((item) => <View key={item.key} style={{ width: 84, gap: 4 }}>
        <Pressable accessibilityRole="link" accessibilityLabel={`${item.person.name}, ${item.role}`} onPress={item.onPress} style={({ pressed }) => ({ gap: 4, opacity: pressed ? 0.7 : 1 })}>
          <View style={{ width: 84, height: 112, borderRadius: 10, overflow: "hidden", backgroundColor: c.surface }}>
            {item.person.image && <CoverImage uri={item.person.image} width={84} style={{ width: "100%", height: "100%" }} />}
          </View>
          <Text numberOfLines={2} style={[s.small, { color: c.text, fontWeight: "700", fontSize: 12, lineHeight: 15 }]}>{item.person.name}</Text>
          <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{item.role}</Text>
        </Pressable>
        {item.second && <Pressable accessibilityRole="link" accessibilityLabel={`Voiced by ${item.second.person.name}`} onPress={item.second.onPress} hitSlop={4}>
          <Text numberOfLines={1} style={[s.small, { fontSize: 11, color: c.link ?? c.accent }]}>{item.second.person.name}</Text>
        </Pressable>}
      </View>)}
      <View style={{ width: 4 }} />
    </ScrollView>
  </View>;
}
