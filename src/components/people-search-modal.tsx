import { useStrings } from "../data/languages";
import { useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { currentUserId } from "../data/auth";
import { fetchFollowers, fetchFollowingIds, setFollowing } from "../data/anilist/activity";
import { invalidateFeeds } from "../data/feed-cache";
import { searchPeople, type SearchPerson } from "../data/search";
import { messageOf } from "../data/error-message";
import { MemberRow } from "./member-row";
import { InlineSpinner } from "./loading-spinner";
import { PeopleSkeleton } from "./home-skeletons";

type Row = SearchPerson & { following?: boolean };
const PEOPLE_INSET = 18;

/** People who follow the member and whom they do not follow back: the one suggestion AniList makes possible. */
async function followBackSuggestions(viewerId: string): Promise<Row[]> {
  const [followers, following] = await Promise.all([fetchFollowers(viewerId, 1), fetchFollowingIds(viewerId)]);
  const known = new Set(following);
  return followers.users.filter((user) => !known.has(user.id)).map((user) => ({ userId: user.id, username: user.name, avatarUrl: user.avatar, reason: "Follows you", following: false }));
}

/** Find People: AniList members by name, with a Follow button on each; before a search, people to follow back. */
export function PeopleSearchModal({ visible, onClose, onFollowed, autoFocusSearch = true, presentation = "modal" }: { visible: boolean; onClose: () => void; onFollowed?: () => void; autoFocusSearch?: boolean; presentation?: "modal" | "screen" }) {
  const t = useStrings();
  const { c, s } = useUI();
  const inputRef = useRef<TextInput>(null);
  const viewerId = currentUserId();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Row[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(visible);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const request = useRef(0);
  const term = query.trim();

  const searchKey = visible ? JSON.stringify([viewerId, term]) : null;
  const [previousSearch, setPreviousSearch] = useState(searchKey);
  if (previousSearch !== searchKey) {
    setPreviousSearch(searchKey);
    if (visible) {
      setError(""); setLoading(true); setPeople([]); setHasMore(false); setPage(1);
    }
  }

  useEffect(() => {
    if (!visible) return;
    const id = ++request.current;
    const load = () => {
      const work = term ? searchPeople(term, 1).then((result) => { if (id === request.current) { setPeople(result.items); setHasMore(result.hasMore); } })
        : viewerId ? followBackSuggestions(viewerId).then((rows) => { if (id === request.current) setPeople(rows); }) : Promise.resolve();
      void work.catch((cause: unknown) => { if (id === request.current) setError(messageOf(cause, "People could not be loaded.")); })
        .finally(() => { if (id === request.current) setLoading(false); });
    };
    // A pause in typing before asking AniList, which allows 30 requests a minute.
    const timer = setTimeout(load, term ? 350 : 0);
    return () => { clearTimeout(timer); request.current += 1; };
  }, [visible, term, viewerId]);

  async function more() {
    if (!term || !hasMore || loading) return;
    const id = request.current;
    setLoading(true);
    try {
      const result = await searchPeople(term, page + 1);
      if (id !== request.current) return;
      setPeople((current) => [...current, ...result.items.filter((item) => !current.some((known) => known.userId === item.userId))]);
      setPage(page + 1); setHasMore(result.hasMore);
    } catch (cause) { if (id === request.current) setError(messageOf(cause, "More people could not be loaded.")); }
    finally { if (id === request.current) setLoading(false); }
  }

  async function follow(person: Row) {
    if (busy || !viewerId) return;
    setBusy(person.userId); setError("");
    try {
      const following = await setFollowing(person.userId, !person.following);
      invalidateFeeds();
      setPeople((current) => current.map((item) => item.userId === person.userId ? { ...item, following } : item));
      if (following) onFollowed?.();
    } catch (cause) { setError(messageOf(cause, "Could not follow this member.")); }
    finally { setBusy(null); }
  }

  const content = <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={{ minHeight: 58, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
        <View style={{ flex: 1, height: 44, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.surface }}>
          <Icon name="search-outline" size={19} color={c.muted} />
          <TextInput ref={inputRef} autoFocus={autoFocusSearch} value={query} onChangeText={setQuery} placeholder={t("Search AniList users")} placeholderTextColor={c.muted} returnKeyType="search" autoCapitalize="none" autoCorrect={false} accessibilityLabel={t("Search AniList users")} style={{ flex: 1, color: c.text, fontSize: 16 }} />
          {!!query && <Pressable accessibilityRole="button" accessibilityLabel={t("Clear search")} onPress={() => { setQuery(""); inputRef.current?.focus(); }} hitSlop={8}><Icon name="close-circle" size={18} color={c.muted} /></Pressable>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t("Close people search")} onPress={onClose} hitSlop={8} style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}><Icon name="close" size={20} /></Pressable>
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 }}>
        <Text accessibilityRole="header" style={[s.sectionTitle, { fontSize: 19 }]}>{t(term ? "People" : "Find People")}</Text>
        {!term && <Text style={[s.small, { marginTop: 4 }]}>{t(viewerId ? "Search by AniList username. People who follow you show here until you follow them back." : "Search by AniList username. Sign in to follow people.")}</Text>}
      </View>
      {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error, paddingHorizontal: 20, paddingVertical: 8 }]}>{error}</Text>}
      {loading && !people.length && <PeopleSkeleton label={t("Finding people")} follow inset={PEOPLE_INSET} />}
      {!loading && !error && !people.length && term && <Text style={[s.body, { paddingHorizontal: 20, paddingTop: 10 }]}>{t("No AniList users matched that search.")}</Text>}
      <FlatList removeClippedSubviews={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: PEOPLE_INSET, paddingBottom: 32 }}
        data={people} keyExtractor={(person) => person.userId} onEndReached={() => void more()} onEndReachedThreshold={0.5}
        renderItem={({ item: person }) => <MemberRow person={person.reason ? { ...person, reason: t(person.reason) } : person} onOpen={presentation === "modal" ? onClose : undefined}
          action={viewerId && person.userId !== viewerId ? <Pressable accessibilityRole="button" accessibilityLabel={`${t(person.following ? "Unfollow" : "Follow")} ${person.username}`} accessibilityState={{ disabled: busy !== null, selected: Boolean(person.following) }} disabled={busy !== null} onPress={() => void follow(person)}
            style={({ pressed }) => ({ minWidth: 92, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: person.following ? c.surface : (c.accentFill ?? c.accent), borderWidth: person.following ? 1 : 0, borderColor: c.border, opacity: pressed ? 0.75 : 1 })}>
            {busy === person.userId ? <InlineSpinner color={person.following ? c.muted : "#FFFFFF"} /> : <Text style={{ color: person.following ? c.text : "#FFFFFF", fontSize: 13, fontWeight: "800" }}>{t(person.following ? "Following" : "Follow")}</Text>}
          </Pressable> : undefined} />}
        ListFooterComponent={loading && people.length ? <View style={{ minHeight: 48, alignItems: "center", justifyContent: "center" }}><InlineSpinner color={c.accent} /></View> : null} />
    </KeyboardAvoidingView>
  </SafeAreaView>;
  if (presentation === "screen") return content;
  return <Modal visible={visible} animationType="none" presentationStyle="fullScreen" onRequestClose={onClose} onShow={() => { if (autoFocusSearch) inputRef.current?.focus(); }}>{content}</Modal>;
}
