import { useStrings } from "../data/languages";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Icon, useUI } from "../design/ui";
import { auth } from "../data/auth";
import { fetchFeed, listAction, type ListPost } from "../data/anilist/activity";
import { feedFresh, readCachedFeed, subscribeFeedsInvalidated, writeFeed } from "../data/feed-cache";
import { isBlocked, useBlockedUsers } from "../data/blocks";
import { timeAgo } from "../data/time-ago";
import { CoverImage } from "./cover-image";
import { UserAvatar } from "./user-avatar";
import { openPost, openProfile } from "./post-card";

const SHOWN = 6;

/** Home's Friends' Activity: the latest list updates from people you follow on AniList. */
export function FriendsActivity({ refreshToken = 0, now = 0, hideEmpty = false, active = true }: { refreshToken?: number; now?: number; hideEmpty?: boolean; active?: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  const [viewerId, setViewerId] = useState<string | null | undefined>(undefined);
  const [posts, setPosts] = useState<ListPost[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const lastRefresh = useRef({ refreshToken: 0, revision: 0 });
  const [initialNow] = useState(Date.now);
  useBlockedUsers();

  useEffect(() => {
    const { subscription } = auth.onAuthStateChange((_event, session) => setViewerId(session?.user.id ?? null)).data;
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => subscribeFeedsInvalidated((reason) => { if (reason !== "own-list") setRevision((value) => value + 1); }), []);

  useFocusEffect(useCallback(() => {
    if (!viewerId || !active) return;
    const controller = new AbortController();
    const onlyList = (page: { posts: { kind: string }[] }) => page.posts.filter((post): post is ListPost => post.kind === "list");
    void (async () => {
      const saved = await readCachedFeed(viewerId, "Following", "list");
      if (controller.signal.aborted) return;
      if (saved) setPosts(onlyList(saved));
      const forced = refreshToken !== lastRefresh.current.refreshToken || revision !== lastRefresh.current.revision;
      if (saved && feedFresh(saved) && !forced) return;
      const page = await fetchFeed("following", "list", 1, controller.signal, viewerId, "background");
      if (controller.signal.aborted) return;
      lastRefresh.current = { refreshToken, revision };
      writeFeed(viewerId, "Following", "list", page);
      setPosts(onlyList(page));
      setFailed(false);
    })().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [viewerId, active, refreshToken, revision]));

  if (!viewerId) return null;
  const shown = (posts ?? []).filter((post) => post.user.id !== viewerId && !isBlocked(post.user.id)).slice(0, SHOWN);
  if (hideEmpty && !shown.length) return null;
  return <View style={{ gap: 12 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { flex: 1 }]}>{t("Friends’ Activity")}</Text>
      <Pressable accessibilityRole="link" accessibilityLabel="See all in Socials" onPress={() => router.push({ pathname: "/community", params: { section: "Following" } } as never)} style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 5, opacity: pressed ? 0.65 : 1 })}>
        <Text style={s.link}>{t("See All")}</Text><Icon name="arrow-forward" size={16} color={c.link ?? c.accent} />
      </Pressable>
    </View>
    {!shown.length && <Text style={s.small}>{failed ? "Could not load your friends’ activity." : posts ? "When people you follow update their lists, it shows here." : "Loading…"}</Text>}
    {shown.map((post) => <Pressable key={post.key} accessibilityRole="button" accessibilityLabel={`${post.user.name} ${listAction(post, t)} ${post.media.title}`} onPress={() => openPost(post)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, opacity: pressed ? 0.7 : 1 })}>
      <Pressable accessibilityRole="link" accessibilityLabel={`Open ${post.user.name}'s profile`} onPress={() => openProfile(post.user)}>
        <UserAvatar userId={post.user.id} url={post.user.avatar} name={post.user.name} size={36} />
      </Pressable>
      <Text numberOfLines={2} style={[s.small, { flex: 1, color: c.text }]}>
        <Text style={{ fontWeight: "800" }}>{post.user.name}</Text> {listAction(post, t).toLowerCase()} <Text style={{ fontWeight: "700" }}>{post.media.title}</Text>
        <Text style={{ color: c.muted }}> · {timeAgo(post.createdAt, now || initialNow, t)}</Text>
      </Text>
      <CoverImage uri={post.media.cover} width={34} style={{ width: 30, height: 43, borderRadius: 4, backgroundColor: c.surface }} />
    </Pressable>)}
  </View>;
}
