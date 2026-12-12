import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { useBackToHome } from "../design/back-home";
import { currentUserId, signInWithAniList } from "../data/auth";
import { fetchNotifications, type AppNotification } from "../data/anilist/notifications";
import { respondToFollowRequest } from "../data/anilist/activity";
import { setUnreadNotificationCount } from "../data/notification-badge";
import { isBlocked, useBlockedUsers } from "../data/blocks";
import { messageOf } from "../data/error-message";
import { timeAgo } from "../data/time-ago";
import { useNoticeActions } from "../data/app-data";
import { ScreenHeader } from "../components/screen-header";
import { UserAvatar } from "../components/user-avatar";
import { CoverImage } from "../components/cover-image";
import { LoadingSpinner, InlineSpinner } from "../components/loading-spinner";
import { openProfile } from "../components/post-card";
import { FadeInOnce } from "../design/motion";

function open(item: AppNotification) {
  const route = item.route;
  if (!route) return;
  if (route.kind === "post") router.push({ pathname: "/post/[key]", params: { key: route.id } } as never);
  else if (route.kind === "profile") { if (item.user) openProfile(item.user); }
  else if (route.kind === "title") router.push({ pathname: "/anime/[id]", params: { id: String(route.id) } });
  else void Linking.openURL(route.url).catch(() => undefined);
}

/** AniList notifications. Opening this screen marks them read on AniList. */
export default function NotificationsScreen() {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const goHome = useBackToHome();
  const { showNotice } = useNoticeActions();
  const viewerId = currentUserId();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(Boolean(viewerId));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [answering, setAnswering] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const request = useRef(0);
  useBlockedUsers();

  const requestPage = useCallback((next: number) => {
    const serial = ++request.current;
    // The first page clears AniList's unread count, so the bell empties too.
    return fetchNotifications(next, next === 1).then((result) => {
      if (serial !== request.current) return;
      setError("");
      if (next === 1) setUnreadNotificationCount(0);
      setItems((current) => next === 1 ? result.items : [...current, ...result.items.filter((item) => !current.some((known) => known.id === item.id))]);
      setPage(next);
      setHasMore(result.hasMore);
      setNow(Date.now());
    }).catch((cause) => {
      if (serial === request.current) setError(messageOf(cause, "Could not load notifications from AniList."));
    }).finally(() => {
      if (serial === request.current) { setLoading(false); setRefreshing(false); }
    });
  }, []);

  useEffect(() => {
    if (viewerId) void requestPage(1);
    return () => { request.current += 1; };
  }, [viewerId, requestPage]);

  function load(next: number, refresh = false) {
    setLoading(true);
    setError("");
    if (refresh) setRefreshing(true);
    return requestPage(next);
  }

  async function answer(item: AppNotification, accept: boolean) {
    if (!item.user) return;
    setAnswering(item.id);
    try {
      await respondToFollowRequest(item.user.id, accept);
      setItems((current) => current.map((row) => row.id === item.id ? { ...row, request: false, text: accept ? "follows you now" : "follow request declined" } : row));
    } catch (cause) { showNotice(messageOf(cause, "Could not answer the request.")); }
    finally { setAnswering(null); }
  }

  const shown = items.filter((item) => !item.user || !isBlocked(item.user.id));

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title="Notifications" backLabel="Go to Home" onBack={goHome} />
    {!viewerId
      ? <View style={{ padding: 20, gap: 12 }}>
        <Text style={s.body}>Sign in with AniList to see likes, replies, new followers and episode alerts.</Text>
        <Pressable accessibilityRole="button" onPress={() => void signInWithAniList()}><Text style={s.link}>Sign In with AniList</Text></Pressable>
      </View>
      : <FlatList removeClippedSubviews={false}
        data={shown}
        keyExtractor={(item) => item.id}
        refreshing={refreshing}
        onRefresh={() => void load(1, true)}
        onEndReached={() => { if (hasMore && !loading && !error && items.length) void load(page + 1); }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 + insets.bottom }}
        renderItem={({ item }) => <FadeInOnce id={`notification:${item.id}`}><Pressable accessibilityRole="button" accessibilityLabel={`${item.user?.name ?? ""} ${item.text}`.trim()} disabled={!item.route} onPress={() => open(item)}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}>
          {item.user
            ? <Pressable accessibilityRole="link" accessibilityLabel={`Open ${item.user.name}'s profile`} onPress={() => openProfile(item.user!)}><UserAvatar userId={item.user.id} url={item.user.avatar} name={item.user.name} size={40} /></Pressable>
            : item.media ? <CoverImage uri={item.media.cover} width={40} style={{ width: 40, height: 56, borderRadius: 6, backgroundColor: c.surface }} />
              : <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: c.surface }}><Icon name="notifications-outline" size={20} color={c.muted} /></View>}
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[s.small, { color: c.text, fontSize: 14, lineHeight: 19 }]}>
              {item.user && <Text style={{ fontWeight: "800" }}>{item.user.name} </Text>}
              {item.text}
              <Text style={{ color: c.muted }}> · {timeAgo(item.createdAt, now)}</Text>
            </Text>
            {item.request && <View style={{ flexDirection: "row", gap: 8 }}>
              {answering === item.id ? <InlineSpinner color={c.accent} /> : <>
                <Pressable accessibilityRole="button" onPress={() => void answer(item, true)} style={{ minHeight: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent) }}><Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>Accept</Text></Pressable>
                <Pressable accessibilityRole="button" onPress={() => void answer(item, false)} style={{ minHeight: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: "center", borderWidth: 1, borderColor: c.border }}><Text style={[s.small, { color: c.text, fontWeight: "700" }]}>Decline</Text></Pressable>
              </>}
            </View>}
          </View>
          {item.user && item.media && <CoverImage uri={item.media.cover} width={34} style={{ width: 30, height: 43, borderRadius: 4, backgroundColor: c.surface }} />}
        </Pressable></FadeInOnce>}
        ListEmptyComponent={loading ? <LoadingSpinner label="Loading notifications" /> : error ? null : <Text style={[s.body, { paddingVertical: 24 }]}>No notifications yet.</Text>}
        ListFooterComponent={<>
          {loading && items.length > 0 && <View style={{ padding: 16, alignItems: "center" }}><InlineSpinner color={c.accent} /></View>}
          {!!error && <Pressable accessibilityRole="button" onPress={() => void load(items.length ? page + 1 : 1)} style={{ minHeight: 48, justifyContent: "center" }}><Text style={s.small}>{error}</Text><Text style={s.link}>Try Again</Text></Pressable>}
        </>}
      />}
  </SafeAreaView>;
}
