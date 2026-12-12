import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, Text, useWindowDimensions, View, type StyleProp, type TextStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { fetchLikes, type FeedUser, type LikeTarget } from "../data/anilist/activity";
import { isBlocked, useBlockedUsers } from "../data/blocks";
import { rememberProfilePreview } from "../data/profile-preview";
import { Icon, useUI } from "../design/ui";
import { LoadingSpinner, InlineSpinner } from "./loading-spinner";
import { SheetModal } from "./sheet-modal";
import { UserAvatar } from "./user-avatar";

type Target = { id: string; type: LikeTarget };

/** The count opens the list of people who liked it; the heart beside it is the like toggle. */
export function LikeCount({ id, type, count, showLabel = true, style, compact = false }: { id: string; type: LikeTarget; count: number; showLabel?: boolean; style?: StyleProp<TextStyle>; compact?: boolean }) {
  const { s } = useUI();
  const [target, setTarget] = useState<Target | null>(null);
  if (count <= 0) return null;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`View ${count} ${count === 1 ? "like" : "likes"}`} onPress={(event) => { event.stopPropagation(); setTarget({ id, type }); }} hitSlop={compact ? { top: 8, bottom: 8 } : undefined} style={({ pressed }) => ({ minHeight: compact ? 32 : 44, minWidth: compact ? 16 : 32, justifyContent: "center", paddingHorizontal: compact ? 0 : 3, opacity: pressed ? 0.65 : 1 })}>
      <Text style={[s.small, style]}>{`${count.toLocaleString()}${showLabel ? count === 1 ? " like" : " likes" : ""}`}</Text>
    </Pressable>
    <LikesSheet target={target} onClose={() => setTarget(null)} />
  </>;
}

export function LikesSheet({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [people, setPeople] = useState<FeedUser[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(target));
  const [error, setError] = useState("");
  const request = useRef(0);
  useBlockedUsers();

  const [previousTarget, setPreviousTarget] = useState(target);
  if (previousTarget !== target) {
    setPreviousTarget(target);
    if (target) {
      setPeople([]); setPage(0); setHasMore(false);
      setLoading(true); setError("");
    }
  }

  const load = useCallback((next: Target, nextPage: number) => {
    const serial = ++request.current;
    return fetchLikes(next.id, next.type, nextPage).then((result) => {
      if (serial !== request.current) return;
      setPeople((current) => nextPage === 1 ? result.users : [...new Map([...current, ...result.users].map((person) => [person.id, person])).values()]);
      setPage(nextPage);
      setHasMore(result.hasMore);
    }).catch(() => { if (serial === request.current) setError("Could not load likes. Try again."); })
      .finally(() => { if (serial === request.current) setLoading(false); });
  }, []);

  useEffect(() => {
    if (!target) return;
    void load(target, 1);
    return () => { request.current += 1; };
  }, [target, load]);

  function loadMore() {
    if (!target || loading) return;
    setLoading(true); setError("");
    void load(target, page + 1);
  }

  function openPerson(person: FeedUser) {
    rememberProfilePreview(person.id, { username: person.name, avatarUrl: person.avatar });
    onClose();
    setTimeout(() => router.push({ pathname: "/profile/[id]", params: { id: person.id } }), 140);
  }

  const visible = people.filter((person) => !isBlocked(person.id));
  return <SheetModal visible={Boolean(target)} onClose={onClose} closeLabel="Close likes" grabber>
    <View style={{ height: height * 0.68, backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20, paddingBottom: insets.bottom }}>
      <View style={{ paddingHorizontal: 18, minHeight: 48, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: c.border }}>
        <Text accessibilityRole="header" style={[s.sectionTitle, { flex: 1 }]}>Likes</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close likes list" onPress={onClose} hitSlop={8} style={{ minHeight: 40, minWidth: 40, alignItems: "center", justifyContent: "center" }}><Icon name="close-outline" size={22} /></Pressable>
      </View>
      <FlatList removeClippedSubviews={false} data={visible} keyExtractor={(person) => person.id} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 20 }} showsVerticalScrollIndicator={false}
        onEndReached={() => { if (hasMore && !error) loadMore(); }} onEndReachedThreshold={0.5}
        renderItem={({ item: person }) => <Pressable accessibilityRole="link" accessibilityLabel={`Open ${person.name}'s profile`} onPress={() => openPerson(person)} style={({ pressed }) => ({ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: c.border, opacity: pressed ? 0.65 : 1 })}>
          <UserAvatar userId={person.id} url={person.avatar} name={person.name} size={40} />
          <Text numberOfLines={1} style={[s.cardTitle, { flex: 1 }]}>{person.name}</Text><Icon name="chevron-forward" size={18} color={c.muted} />
        </Pressable>}
        ListEmptyComponent={loading ? <LoadingSpinner label="Loading likes" /> : !error ? <Text style={[s.body, { paddingVertical: 24, textAlign: "center" }]}>No likes to show yet.</Text> : null}
        ListFooterComponent={<>
          {loading && people.length > 0 && <View style={{ padding: 16, alignItems: "center" }}><InlineSpinner color={c.accent} /></View>}
          {!!error && target && <Pressable accessibilityRole="button" onPress={loadMore} style={{ minHeight: 48, justifyContent: "center" }}><Text style={s.link}>{error}</Text></Pressable>}
        </>}
      />
    </View>
  </SheetModal>;
}
