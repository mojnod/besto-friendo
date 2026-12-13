import { openConversation } from "./private-message";
import { useStrings } from "../data/languages";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { currentUserId } from "../data/auth";
import { deletePost, deleteReply, fetchPost, fetchReplies, saveReply, toggleLike, type FeedPost, type FeedReply } from "../data/anilist/activity";
import { postPreview } from "../data/feed-preview";
import { invalidateFeeds } from "../data/feed-cache";
import { blockUser, isBlocked, useBlockedUsers } from "../data/blocks";
import { messageOf } from "../data/error-message";
import { timeAgo } from "../data/time-ago";
import { useNoticeActions } from "../data/app-data";
import { showDialog } from "../design/dialog";
import { PostCard, PostMenu, openProfile } from "./post-card";
import { PostComposer } from "./post-composer";
import { AniListText } from "./anilist-text";
import { LikeCount } from "./likes-sheet";
import { UserAvatar } from "./user-avatar";
import { PostSkeleton } from "./home-skeletons";
import { ScreenHeader } from "./screen-header";
import { InlineSpinner } from "./loading-spinner";
import { FadeInOnce } from "../design/motion";

type FeedPane = {
  post: FeedPost;
  onClose: () => void;
  onLike: (post: FeedPost) => void;
  onMenu: (post: FeedPost) => void;
  onReplyChange: (id: string, delta: number) => void;
};

/** Standalone routes fetch their post. In the feed the selected row owns the live counts and menu. */
export function PostDetail({ id, pane }: { id: string; pane?: FeedPane }) {
  const inline = !!pane;
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { showNotice } = useNoticeActions();
  const [loaded, setPost] = useState<FeedPost | null>(() => inline ? null : postPreview(id));
  const post = pane?.post ?? loaded;
  const [state, setState] = useState<"loading" | "ready" | "missing">(() => post ? "ready" : "loading");
  const [replies, setReplies] = useState<FeedReply[]>([]);
  const [repliesPage, setRepliesPage] = useState(0);
  const [moreReplies, setMoreReplies] = useState(false);
  const [repliesLoading, setRepliesLoading] = useState(true);
  const [menuPost, setMenuPost] = useState<FeedPost | null>(null);
  const [now] = useState(() => Date.now());
  const t = useStrings();
  const viewerId = currentUserId();
  useBlockedUsers();

  useEffect(() => {
    if (inline) return;
    const controller = new AbortController();
    void fetchPost(id, controller.signal).then((found) => {
      if (controller.signal.aborted) return;
      setPost(found);
      setState(found ? "ready" : "missing");
    }, () => { if (!controller.signal.aborted) setState((current) => current === "ready" ? current : "missing"); });
    return () => controller.abort();
  }, [id, inline]);

  const fetching = useRef<AbortController | null>(null);
  const [replyError, setReplyError] = useState(false);
  const loadReplies = useCallback((page: number) => {
    if (fetching.current) return;
    const controller = new AbortController();
    fetching.current = controller;
    setReplyError(false);
    setRepliesLoading(true);
    return fetchReplies(id, page, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setReplies((current) => page === 1 ? result.replies : [...current, ...result.replies]);
      setRepliesPage(page);
      setMoreReplies(result.hasMore);
    }).catch(() => {
      if (!controller.signal.aborted) setReplyError(true);
    }).finally(() => {
      if (fetching.current !== controller) return;
      fetching.current = null;
      setRepliesLoading(false);
    });
  }, [id]);
  useEffect(() => {
    void loadReplies(1);
    return () => {
      fetching.current?.abort();
      fetching.current = null;
    };
  }, [loadReplies]);

  function loadMoreReplies() {
    if (repliesLoading || replyError || !moreReplies) return;
    void loadReplies(repliesPage + 1);
  }

  function likePost(target: FeedPost) {
    if (!viewerId) { showNotice("Sign in with AniList to like posts."); return; }
    const liked = !target.liked;
    setPost({ ...target, liked, likeCount: Math.max(0, target.likeCount + (liked ? 1 : -1)) });
    void toggleLike(target.id, "ACTIVITY").then((result) => setPost((current) => current && { ...current, ...result }), (cause: unknown) => {
      setPost(target);
      showNotice(messageOf(cause, "Your like could not be saved."));
    });
  }

  function likeReply(reply: FeedReply) {
    if (!viewerId) { showNotice("Sign in with AniList to like replies."); return; }
    const liked = !reply.liked;
    const change = (next: Partial<FeedReply>) => setReplies((current) => current.map((row) => row.id === reply.id ? { ...row, ...next } : row));
    change({ liked, likeCount: Math.max(0, reply.likeCount + (liked ? 1 : -1)) });
    void toggleLike(reply.id, "ACTIVITY_REPLY").then(change, (cause: unknown) => {
      change({ liked: reply.liked, likeCount: reply.likeCount });
      showNotice(messageOf(cause, "Your like could not be saved."));
    });
  }

  function removeReply(reply: FeedReply) {
    showDialog("Delete this reply?", "It will be deleted from AniList.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        void deleteReply(reply.id).then(() => {
          setReplies((current) => current.filter((row) => row.id !== reply.id));
          pane?.onReplyChange(id, -1);
          setPost((current) => current && { ...current, replyCount: Math.max(0, current.replyCount - 1) });
          invalidateFeeds();
        }, (cause: unknown) => showNotice(messageOf(cause, "The reply could not be deleted.")));
      } },
    ]);
  }

  async function reply(text: string) {
    const saved = await saveReply(id, text);
    setReplies((current) => [...current, saved]);
    pane?.onReplyChange(id, 1);
    setPost((current) => current && { ...current, replyCount: current.replyCount + 1 });
    invalidateFeeds();
  }

  // The author's first reply is already shown inside the post (see authorNote), so it is not repeated below it.
  const shownReplies = replies.filter((row) => !isBlocked(row.user.id) && row.id !== post?.authorNote?.id);

  return <SafeAreaView edges={inline ? [] : ["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title={t("Post")} onBack={pane?.onClose} backLabel={inline ? "Close" : "Back"} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 54 : 0}>
      {/* Replies are a list that draws only what is near the screen: a busy post has hundreds, many with GIFs. */}
      <FlatList removeClippedSubviews={false} data={post ? shownReplies : []} keyExtractor={(row) => String(row.id)} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        initialNumToRender={8} maxToRenderPerBatch={8} windowSize={9}
        onEndReached={loadMoreReplies} onEndReachedThreshold={0.8}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 + (inline ? 0 : insets.bottom), maxWidth: 620, width: "100%", alignSelf: "center" }}
        ListHeaderComponent={<>
          {state === "loading" && <PostSkeleton label={t("Loading post")} style={{ paddingTop: 20 }} />}
          {state === "missing" && <Text style={[s.body, { marginTop: 12 }]}>This post is no longer available. It may have been deleted or made private.</Text>}
          {post && <>
            {post.kind === "message" && post.private && viewerId && (viewerId === post.user.id || viewerId === post.recipient.id) && <Pressable accessibilityRole="button" style={{ paddingVertical: 10 }} onPress={() => openConversation(viewerId === post.user.id ? post.recipient.id : post.user.id, post.id)}><Text style={s.link}>{t("Open conversation")}</Text></Pressable>}
            <PostCard post={post} now={now} onLike={pane?.onLike ?? likePost} onMenu={pane?.onMenu ?? setMenuPost} detail />
            <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, marginHorizontal: -16 }} />
            <Text accessibilityRole="header" style={[s.sectionTitle, { marginTop: 14, marginBottom: 4 }]}>{post.replyCount ? `${post.replyCount.toLocaleString()} ${t(post.replyCount === 1 ? "Reply" : "Replies")}` : t("Replies")}</Text>
          </>}
        </>}
        renderItem={({ item: row }) => <FadeInOnce id={`reply:${row.id}`} style={{ flexDirection: "row", gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
          <Pressable accessibilityRole="link" accessibilityLabel={`Open ${row.user.name}'s profile`} onPress={() => openProfile(row.user)}>
            <UserAvatar userId={row.user.id} url={row.user.avatar} name={row.user.name} size={32} />
          </Pressable>
          <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text numberOfLines={1} style={[s.cardTitle, { flexShrink: 1, fontSize: 14 }]} onPress={() => openProfile(row.user)}>{row.user.name}</Text>
              <Text style={[s.small, { fontSize: 12 }]}>· {timeAgo(row.createdAt, now, t)}</Text>
              <View style={{ flex: 1 }} />
              {viewerId === row.user.id && <Pressable accessibilityRole="button" accessibilityLabel="Delete your reply" onPress={() => removeReply(row)} hitSlop={8}><Icon name="trash-outline" size={16} color={c.muted} /></Pressable>}
            </View>
            <AniListText names={[row.user.name]} source={row.text} style={[s.body, { color: c.text, fontSize: 14, lineHeight: 20 }]} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={row.liked ? "Unlike reply" : "Like reply"} accessibilityState={{ selected: row.liked }} onPress={() => likeReply(row)} hitSlop={8} style={{ minHeight: 28, justifyContent: "center" }}>
                <Icon name={row.liked ? "heart" : "heart-outline"} size={16} color={row.liked ? c.accent : c.muted} />
              </Pressable>
              <LikeCount id={row.id} type="ACTIVITY_REPLY" count={row.likeCount} showLabel={false} compact />
            </View>
          </View>
        </FadeInOnce>}
        ListFooterComponent={post ? <>
          {repliesLoading && <View style={{ padding: 16, alignItems: "center" }}><InlineSpinner color={c.accent} /></View>}
          {replyError && <Pressable accessibilityRole="button" onPress={() => void loadReplies(repliesPage + 1)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>{t("Try Again")}</Text></Pressable>}
          {!replyError && !repliesLoading && moreReplies && <Pressable accessibilityRole="button" onPress={loadMoreReplies} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>{t("Show More Replies")}</Text></Pressable>}
          {!replyError && !repliesLoading && !shownReplies.length && <Text style={[s.small, { paddingVertical: 8 }]}>{t("No replies yet.")}</Text>}
          <View style={{ marginTop: 14 }}>
            {viewerId
              ? <PostComposer placeholder={t("Reply to {name}").replace("{name}", () => post.user.name)} submitLabel="Reply" compact onSubmit={reply} />
              : <Text style={s.small}>{t("Sign in with AniList to reply.")}</Text>}
          </View>
        </> : null} />
    </KeyboardAvoidingView>
    {!inline && <PostMenu post={menuPost} viewerId={viewerId} onClose={() => setMenuPost(null)}
      onDelete={(target) => showDialog("Delete this post?", "It will be deleted from AniList with its replies.", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => { void deletePost(target.id).then(() => { invalidateFeeds(); router.back(); }, (cause: unknown) => showNotice(messageOf(cause, "The post could not be deleted."))); } },
      ])}
      onHide={(target) => { void blockUser(target.user.id).then(() => { showNotice(`${target.user.name} is hidden`); router.back(); }); }} />}
  </SafeAreaView>;
}
