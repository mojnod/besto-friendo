import { useStrings } from "../../data/languages";
import { Translatable } from "../../components/translation";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../../design/ui";
import { currentUserId } from "../../data/session";
import { fetchThread, peekThread, threadOf } from "../../data/anilist/forum";
import type { ThreadPost } from "../../data/anilist/activity";
import { messageOf } from "../../data/error-message";
import { timeAgo } from "../../data/time-ago";
import { ScreenHeader } from "../../components/screen-header";
import { EpisodeForum } from "../../components/episode-forum";
import { PostSkeleton } from "../../components/home-skeletons";
import { openProfile } from "../../components/post-card";
import { UserAvatar } from "../../components/user-avatar";

/** One AniList forum thread, opened from Socials: its opening post and every comment, to read, like and reply to. */
export default function ForumThread() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const [loaded, setLoaded] = useState<{ id: string; post: ThreadPost | null; error: string } | null>(() => {
    const held = peekThread(id);
    return held ? { id, post: held, error: "" } : null;
  });
  const [order, setOrder] = useState<"recent" | "top">("recent");
  const [attempt, setAttempt] = useState(0);
  const [now] = useState(() => Date.now());
  const current = loaded?.id === id ? loaded : null;
  const signedIn = Boolean(currentUserId());

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void fetchThread(id, controller.signal).then(
      (post) => { if (!controller.signal.aborted) setLoaded((held) => post || !held?.post ? { id, post, error: "" } : held); },
      (cause: unknown) => { if (!controller.signal.aborted) setLoaded((held) => held?.id === id && held.post ? held : { id, post: null, error: messageOf(cause, "This thread could not be loaded.") }); },
    );
    return () => controller.abort();
  }, [id, attempt]);

  const chip = (label: string, selected: boolean, onPress: () => void) => <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress}
    style={({ pressed }) => ({ minHeight: 34, paddingHorizontal: 12, justifyContent: "center", borderRadius: 17, backgroundColor: selected ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}>
    <Text style={{ color: selected ? c.accent : c.text, fontSize: 13, fontWeight: "800" }}>{label}</Text>
  </Pressable>;

  const post = current?.post ?? null;
  const header = post ? <View style={{ gap: 10, paddingTop: 4, paddingBottom: 12 }}>
    <Translatable source={post.title} names={post.media.map(media => media.title)}>{text => <Text accessibilityRole="header" style={[s.title, { fontSize: 21, lineHeight: 27 }]}>{text}</Text>}</Translatable>
    {(post.categories.length > 0 || post.media.length > 0) && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {post.media.map((media) => <Pressable key={media.id} accessibilityRole="link" accessibilityLabel={`Open ${media.title}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(media.id) } })}
        style={({ pressed }) => ({ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11, backgroundColor: c.accentSoft, opacity: pressed ? 0.7 : 1 })}>
        <Text numberOfLines={1} style={{ color: c.accent, fontSize: 11, fontWeight: "800" }}>{media.title}</Text>
      </Pressable>)}
      {post.categories.map((category) => <View key={category} style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11, backgroundColor: c.surface }}><Text style={{ color: c.muted, fontSize: 11, fontWeight: "700" }}>{category}</Text></View>)}
    </View>}
    <Pressable accessibilityRole="link" accessibilityLabel={`Started by ${post.user.name}. Open their profile`} onPress={() => openProfile(post.user)} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <UserAvatar userId={post.user.id} url={post.user.avatar} name={post.user.name} size={26} />
      <Text style={s.small}><Text style={{ color: c.text, fontWeight: "700" }}>{post.user.name}</Text> · {timeAgo(post.startedAt, now, t)} · {post.viewCount.toLocaleString()} views</Text>
    </Pressable>
    <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 8 }}>
      {chip("Newest", order === "recent", () => setOrder("recent"))}
      {chip("Top", order === "top", () => setOrder("top"))}
    </View>
  </View> : <View />;

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title={t("Forum")} right={post?.siteUrl ? <Pressable accessibilityRole="link" accessibilityLabel={t("Open on AniList")} onPress={() => { void Linking.openURL(post.siteUrl!).catch(() => undefined); }} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Icon name="open-outline" size={20} /></Pressable> : undefined} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 54 : 0}>
      {post ? <View style={{ flex: 1, paddingBottom: insets.bottom }}>
        <EpisodeForum key={post.id} thread={threadOf(post)} header={header} order={order} signedIn={signedIn} locked={post.locked} openingOpen />
      </View>
        : current?.error ? <Pressable accessibilityRole="button" onPress={() => { setLoaded(null); setAttempt((value) => value + 1); }} style={{ padding: 20 }}><Text accessibilityRole="alert" style={s.body}>{current.error}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>
          : current && !current.post ? <Text style={[s.body, { padding: 20 }]}>This thread no longer exists on AniList.</Text>
            : <View style={{ paddingHorizontal: 16 }}><PostSkeleton label="Loading thread" style={{ paddingTop: 12 }} /></View>}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
