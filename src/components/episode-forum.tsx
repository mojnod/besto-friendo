import { useStrings } from "../data/languages";
import { ActionSheet } from "./action-sheet";
import { useDiscussionComposer } from "./use-discussion-composer";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { FlatList, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon, useUI } from "../design/ui";
import { currentViewer } from "../data/auth";
import { toggleLike } from "../data/anilist/activity";
import { deleteThreadComment, fetchThreadComments, saveThreadComment, type EpisodeThread, type ForumComment } from "../data/anilist/forum";
import { fetchUserProfile } from "../data/anilist/users";
import { isBlocked } from "../data/blocks";
import { messageOf } from "../data/error-message";
import { timeAgo } from "../data/time-ago";
import { useNoticeActions } from "../data/app-data";
import { showDialog } from "../design/dialog";
import { AniListText } from "./anilist-text";
import { LikeCount } from "./likes-sheet";
import { openProfile, reportOnAniList } from "./post-card";
import { PostComposer } from "./post-composer";
import { UserAvatar } from "./user-avatar";
import { PostSkeleton } from "./home-skeletons";
import { InlineSpinner } from "./loading-spinner";

/** Replies deeper than this are drawn at this depth, so a long back-and-forth stays readable on a phone. */
const MAX_DEPTH = 2;

function mapTree(rows: ForumComment[], id: string, change: (row: ForumComment) => ForumComment | null): ForumComment[] {
  return rows.flatMap((row) => {
    if (row.id === id) { const next = change(row); return next ? [next] : []; }
    return [{ ...row, replies: mapTree(row.replies, id, change) }];
  });
}

/** Opens a profile; replies from AniList carry only a name, so it is looked up first. */
function openMember(user: ForumComment["user"], onMissing: () => void) {
  if (user.id) { openProfile(user); return; }
  void fetchUserProfile(user.name, { byName: true }).then((profile) => {
    if (profile) openProfile({ id: profile.id, name: profile.name, avatar: profile.avatar }); else onMissing();
  }, onMissing);
}

/**
 * An AniList forum thread: its opening post, then the comments with their replies. Used by episode chat (an episode's
 * discussion thread) and by any thread opened from Socials.
 */
export function EpisodeForum({ thread, header, discussionLabel, order, signedIn, locked = false, openingOpen = false }: { thread: EpisodeThread; header: ReactElement; discussionLabel?: string; order: "recent" | "top"; signedIn: boolean; locked?: boolean; openingOpen?: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  const { showNotice } = useNoticeActions();
  const [comments, setComments] = useState<ForumComment[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState<ForumComment | null>(null);
  const composer = useDiscussionComposer();
  const [replyTo, setReplyTo] = useState<ForumComment | null>(null);
  const [bodyOpen, setBodyOpen] = useState(openingOpen);
  const [now, setNow] = useState(() => Date.now());
  const request = useRef<AbortController | null>(null);
  const viewer = currentViewer();

  const load = useCallback((next: number) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    void fetchThreadComments(thread.id, next, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setComments((current) => next === 1 ? result.comments : [...current, ...result.comments.filter((row) => !current.some((held) => held.id === row.id))]);
      setPage(next); setHasMore(result.hasMore); setStatus("ready"); setNow(Date.now()); setMore(false);
    }, (cause: unknown) => {
      if (controller.signal.aborted) return;
      setMore(false);
      if (next === 1) setStatus("error"); else showNotice(messageOf(cause, "More comments could not be loaded."));
    });
    return controller;
  }, [thread.id, showNotice]);

  // The parent keys this component by thread, so a new thread starts from fresh state.
  useEffect(() => {
    const controller = load(1);
    return () => controller.abort();
  }, [load]);

  const shown = useMemo(() => {
    const visible = comments.filter((row) => !isBlocked(row.user.id));
    const time = (row: ForumComment) => Date.parse(row.createdAt);
    return [...visible].sort((a, b) => order === "top" ? b.likeCount - a.likeCount || time(a) - time(b) : time(b) - time(a));
  }, [comments, order]);

  const mine = (row: ForumComment) => Boolean(viewer) && (row.user.id ? row.user.id === String(viewer?.id) : row.user.name === viewer?.name);

  function like(row: ForumComment) {
    if (!signedIn) { showNotice("Sign in with AniList to like comments."); return; }
    const liked = !row.liked;
    const set = (patch: Partial<ForumComment>) => setComments((current) => mapTree(current, row.id, (held) => ({ ...held, ...patch })));
    set({ liked, likeCount: Math.max(0, row.likeCount + (liked ? 1 : -1)) });
    void toggleLike(row.id, "THREAD_COMMENT").then(set, (cause: unknown) => {
      set({ liked: row.liked, likeCount: row.likeCount });
      showNotice(messageOf(cause, "Your like could not be saved."));
    });
  }

  function remove(row: ForumComment) {
    showDialog("Delete this comment?", "It will be deleted from the AniList forum.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        void deleteThreadComment(row.id).then(() => setComments((current) => mapTree(current, row.id, () => null)),
          (cause: unknown) => showNotice(messageOf(cause, "The comment could not be deleted.")));
      } },
    ]);
  }

  async function send(text: string) {
    const saved = await saveThreadComment(thread.id, text, replyTo?.id);
    if (replyTo) setComments((current) => mapTree(current, replyTo.id, (row) => ({ ...row, replies: [...row.replies, saved] })));
    else setComments((current) => [...current, saved]);
    setReplyTo(null);
  }

  function renderComment(row: ForumComment, depth: number): ReactElement | null {
    if (row.user.id && isBlocked(row.user.id)) return null;
    return <View key={row.id} style={{ marginLeft: depth > 0 ? 14 : 0, paddingLeft: depth > 0 ? 12 : 0, borderLeftWidth: depth > 0 ? 2 : 0, borderColor: c.border }}>
      <View style={{ flexDirection: "row", gap: 10, paddingVertical: 9 }}>
        <Pressable accessibilityRole="link" accessibilityLabel={`Open ${row.user.name}'s profile`} onPress={() => openMember(row.user, () => showNotice("That profile could not be opened."))}>
          <UserAvatar userId={row.user.id || null} url={row.user.avatar} name={row.user.name} size={depth ? 26 : 32} />
        </Pressable>
        <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text numberOfLines={1} style={[s.cardTitle, { flexShrink: 1, fontSize: 14 }]} onPress={() => openMember(row.user, () => showNotice("That profile could not be opened."))}>{row.user.name}</Text>
            <Text style={[s.small, { fontSize: 12 }]}>· {timeAgo(row.createdAt, now, t)}</Text>
            <View style={{ flex: 1 }} />
            {(mine(row) || !!thread.siteUrl) && <Pressable accessibilityRole="button" accessibilityLabel={`More options for ${row.user.name}’s comment`} onPress={() => setMenu(row)} hitSlop={10} style={{ width: 26, height: 24, alignItems: "center", justifyContent: "center" }}>
              <Icon name="ellipsis-horizontal" size={17} color={c.muted} />
            </Pressable>}
          </View>
          <AniListText names={[row.user.name]} source={row.text} style={[s.body, { color: c.text, fontSize: 14, lineHeight: 20 }]} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={row.liked ? "Unlike comment" : "Like comment"} accessibilityState={{ selected: row.liked }} onPress={() => like(row)} hitSlop={8} style={{ minHeight: 28, justifyContent: "center" }}>
                <Icon name={row.liked ? "heart" : "heart-outline"} size={16} color={row.liked ? c.accent : c.muted} />
              </Pressable>
              <LikeCount id={row.id} type="THREAD_COMMENT" count={row.likeCount} showLabel={false} compact />
            </View>
            {signedIn && !locked && <Pressable accessibilityRole="button" accessibilityLabel={`Reply to ${row.user.name}`} onPress={() => { composer.show(); setReplyTo(row); }} hitSlop={8} style={{ minHeight: 28, justifyContent: "center" }}>
              <Text style={[s.small, { fontWeight: "700" }]}>{t("Reply")}</Text>
            </Pressable>}
          </View>
        </View>
      </View>
      {row.replies.map((child) => renderComment(child, Math.min(MAX_DEPTH, depth + 1)))}
    </View>;
  }

  const opening = <View style={{ gap: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
    <Text style={s.small}>Forum thread by {thread.user.name} · {thread.replyCount.toLocaleString()} {thread.replyCount === 1 ? "comment" : "comments"}</Text>
    {!!thread.body.trim() && <>
      <View style={{ maxHeight: bodyOpen ? undefined : 180, overflow: "hidden" }}><AniListText source={thread.body} style={[s.body, { color: c.text, fontSize: 14, lineHeight: 20 }]} /></View>
      <Pressable accessibilityRole="button" onPress={() => setBodyOpen((open) => !open)} hitSlop={6}><Text style={s.link}>{bodyOpen ? "Show Less" : "Read the Opening Post"}</Text></Pressable>
    </>}
    {!!thread.siteUrl && <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(thread.siteUrl ?? "").catch(() => undefined); }} hitSlop={6}><Text style={s.link}>{t("Open on AniList")}</Text></Pressable>}
  </View>;

  return <View style={{ flex: 1 }}>
    <ActionSheet visible={!!menu} title={menu?.user.name} onClose={() => setMenu(null)} items={!menu ? [] : mine(menu)
      ? [{ label: "Delete comment", icon: "trash-outline", destructive: true, onPress: () => remove(menu) }]
      : [{ label: "Report on AniList", icon: "flag-outline", onPress: () => reportOnAniList(`${thread.siteUrl}/comment/${menu.id}`, "comment") }]} />
    <FlatList {...composer.scroll} removeClippedSubviews={false}
      data={status === "ready" ? shown : []}
      keyExtractor={(row) => row.id}
      renderItem={({ item }) => renderComment(item, 0)}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 + composer.height, maxWidth: 620, width: "100%", alignSelf: "center" }}
      ListHeaderComponent={<>{header}{opening}</>}
      ListEmptyComponent={status === "loading" ? <PostSkeleton label="Loading forum comments" style={{ paddingTop: 12 }} />
        : status === "error" ? <Pressable accessibilityRole="button" onPress={() => { setStatus("loading"); load(1); }} style={{ paddingTop: 12 }}><Text style={s.body}>The comments could not be loaded. <Text style={s.link}>Try again</Text></Text></Pressable>
          : <Text style={[s.body, { paddingTop: 12 }]}>No comments on this thread yet.</Text>}
      ListFooterComponent={status === "ready" && hasMore ? <Pressable accessibilityRole="button" disabled={more} onPress={() => { setMore(true); load(page + 1); }} style={{ minHeight: 48, alignItems: "center", justifyContent: "center" }}>
        {more ? <InlineSpinner color={c.accent} /> : <Text style={s.link}>Show More Comments</Text>}
      </Pressable> : null}
    />
    <View onLayout={composer.onLayout} style={{ position: "absolute", bottom: 0, backgroundColor: c.background, display: composer.hidden ? "none" : "flex", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, maxWidth: 620, width: "100%", alignSelf: "center", gap: 8 }}>
      {!!replyTo && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text numberOfLines={1} style={[s.small, { flex: 1 }]}>Replying to {replyTo.user.name}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={() => setReplyTo(null)} hitSlop={8}><Icon name="close" size={18} color={c.muted} /></Pressable>
      </View>}
      {locked ? <Text style={s.small}>This thread is locked on AniList.</Text> : signedIn
        ? <PostComposer key={replyTo?.id ?? "thread"} placeholder={replyTo ? `Reply to ${replyTo.user.name}` : discussionLabel ? `Comment on ${discussionLabel}` : "Write a comment"} submitLabel="Send" compact scrolling={composer.hidden} autoFocus={Boolean(replyTo)} onSubmit={send} />
        : <Text style={s.small}>Sign in with AniList to comment.</Text>}
    </View>
  </View>;
}
