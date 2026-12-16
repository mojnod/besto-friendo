import { requestTranslation, translator } from "../data/translation";
import { useStrings } from "../data/languages";
import { memo, useState } from "react";
import { Linking, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { raised, Icon, useUI } from "../design/ui";
import { listAction, postSummary, type FeedPost, type ThreadPost } from "../data/anilist/activity";
import { rememberPost } from "../data/feed-preview";
import { rememberThread } from "../data/anilist/forum";
import { rememberProfilePreview } from "../data/profile-preview";
import { timeAgo } from "../data/time-ago";
import { AniListText } from "./anilist-text";
import { CollapsiblePostBody } from "./collapsible-post-body";
import { CoverImage } from "./cover-image";
import { LikeCount } from "./likes-sheet";
import { UserAvatar } from "./user-avatar";
import { ActionSheet, type ActionSheetItem } from "./action-sheet";
import { showDialog } from "../design/dialog";

const AVATAR = 40;

export function openProfile(user: { id: string; name: string; avatar: string | null }) {
  if (!user.id) return;
  rememberProfilePreview(user.id, { username: user.name, avatarUrl: user.avatar });
  router.push({ pathname: "/profile/[id]", params: { id: user.id } });
}

export function openPost(post: FeedPost) {
  if (post.kind === "thread") { rememberThread(post); router.push({ pathname: "/forum/[id]", params: { id: post.id } } as never); return; }
  rememberPost(post);
  router.push({ pathname: "/post/[key]", params: { key: post.id } } as never);
}

/**
 * One AniList activity in a feed: a status post, a list update or a profile message. Tapping the body opens the post
 * with its replies; the heart likes it on AniList.
 */
export const PostCard = memo(function PostCard({ post, now, onLike, onMenu, onOpen, selected, detail = false, visible }: {
  post: FeedPost;
  now: number;
  onLike: (post: FeedPost) => void;
  onMenu: (post: FeedPost) => void;
  /** On the post's own page: no tap-through, and the text is never shortened. */
  detail?: boolean;
  onOpen?: (post: FeedPost) => void;
  selected?: boolean;
  /** True while this post is on screen: prioritizes its images and plays GIFs. */
  visible?: boolean;
}) {
  const { c, s } = useUI();
  const t = useStrings();
  if (post.kind === "thread") return <ThreadCard post={post} now={now} onLike={onLike} onMenu={onMenu} />;
  const openMedia = post.kind === "list" ? () => router.push({ pathname: "/anime/[id]", params: { id: String(post.media.id) } }) : undefined;
  const open = detail ? undefined : () => (onOpen ?? openPost)(post);
  return <View style={{ flexDirection: "row", gap: 11, marginHorizontal: -16, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, backgroundColor: selected ? c.accentSoft : undefined, borderBottomWidth: detail ? 0 : StyleSheet.hairlineWidth, borderColor: c.border }}>
    <Pressable accessibilityRole="link" accessibilityLabel={`Open ${post.user.name}'s profile`} onPress={() => openProfile(post.user)} hitSlop={4}>
      <UserAvatar userId={post.user.id} url={post.user.avatar} name={post.user.name} size={AVATAR} />
    </Pressable>
    <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
      <View style={{ minHeight: 24, flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text numberOfLines={1} style={[s.cardTitle, { flexShrink: 1, fontSize: 15 }]} onPress={() => openProfile(post.user)}>{post.user.name}</Text>
        {post.kind === "message" && <>
          <Icon name="arrow-forward" size={13} color={c.muted} />
          <Text numberOfLines={1} style={[s.cardTitle, { flexShrink: 1, fontSize: 15 }]} onPress={() => openProfile(post.recipient)}>{post.recipient.name}</Text>
          {post.private && <Icon name="lock-closed-outline" size={13} color={c.muted} />}
        </>}
        <Text style={[s.small, { fontSize: 12 }]}>· {timeAgo(post.createdAt, now, t)}</Text>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Post options" onPress={() => onMenu(post)} hitSlop={10} style={{ width: 28, height: 24, alignItems: "flex-end", justifyContent: "center" }}>
          <Icon name="ellipsis-horizontal" size={18} color={c.muted} />
        </Pressable>
      </View>
      <CollapsiblePostBody id={post.key} detail={detail} background={selected ? c.accentSoft : c.background}>
      <Pressable disabled={!open} accessibilityState={{ selected }} onPress={open} accessibilityRole={open ? "button" : undefined} accessibilityLabel={open ? `${post.user.name}: ${postSummary(post).slice(0, 140)}. Open post` : undefined}>
        {post.kind === "list"
          ? <Pressable accessibilityRole={onOpen ? "button" : "link"} accessibilityLabel={`${listAction(post, t)} ${post.media.title}`} onPress={onOpen ? open : openMedia} style={({ pressed }) => ({ flexDirection: "row", gap: 10, alignItems: "center", padding: 8, borderRadius: 12, ...raised(c), opacity: pressed ? 0.75 : 1 })}>
            <CoverImage uri={post.media.cover} width={46} style={{ width: 40, height: 58, borderRadius: 6, backgroundColor: c.surface }} />
            <Text style={[s.body, { flex: 1, color: c.text }]}>
              <Text>{listAction(post, t)} </Text>
              <Text accessibilityRole="link" onPress={openMedia} style={{ fontWeight: "800" }}>{post.media.title}</Text>
            </Text>
          </Pressable>
          : <AniListText source={post.text} postId={post.id} names={[post.user.name, ...(post.kind === "message" ? [post.recipient.name] : [])]} mode={post.kind === "text" && (detail || visible !== undefined) ? "post" : undefined} visible={visible} style={[s.body, { color: c.text, fontSize: 15, lineHeight: 21 }]} />}
        {/* The author's own first reply reads as part of the post, under what it comments on. */}
        {post.authorNote && <View style={{ marginTop: 8 }}><AniListText source={post.authorNote.text} postId={post.kind === "list" ? post.id : undefined} names={[post.user.name, ...(post.kind === "list" ? [post.media.title] : [])]} visible={visible} style={[s.body, { color: c.text, fontSize: 15, lineHeight: 21 }]} /></View>}
      </Pressable>
      </CollapsiblePostBody>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 36 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${post.replyCount} ${post.replyCount === 1 ? "reply" : "replies"}`} disabled={!open} onPress={open} hitSlop={6} style={{ flexDirection: "row", alignItems: "center", gap: 5, minHeight: 32 }}>
          <Icon name="chatbubble-outline" size={18} color={c.muted} />
          {post.replyCount > 0 && <Text style={s.small}>{post.replyCount.toLocaleString()}</Text>}
        </Pressable>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={post.liked ? "Unlike" : "Like"} accessibilityState={{ selected: post.liked }} onPress={() => onLike(post)} hitSlop={8} style={{ minHeight: 32, justifyContent: "center" }}>
            <Icon name={post.liked ? "heart" : "heart-outline"} size={19} color={post.liked ? c.accent : c.muted} />
          </Pressable>
          <LikeCount id={post.id} type="ACTIVITY" count={post.likeCount} showLabel={false} compact />
        </View>
      </View>
    </View>
  </View>;
});

/** Markup and links out, for a two-line preview of a thread's opening post. */
function plainPreview(text: string): string {
  return text
    .replace(/~!([\s\S]*?)!~/g, "[spoiler]")
    .replace(/(img|webm|youtube|video)\d*%?\(([^)]*)\)/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_~`>]+/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const compactCount = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

/**
 * A forum thread in the feed, laid out like AniList's forum list: title, a line of the opening post, who replied last,
 * views and replies, and its categories. Tapping opens the thread with its comments.
 */
const ThreadCard = memo(function ThreadCard({ post, now, onLike, onMenu }: { post: ThreadPost; now: number; onLike: (post: FeedPost) => void; onMenu: (post: FeedPost) => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  const preview = plainPreview(post.text);
  const last = post.replyUser ?? post.user;
  return <View style={{ marginHorizontal: -16, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, gap: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Forum thread: ${post.title}. ${post.replyCount} replies. Open thread`} onPress={() => openPost(post)} style={({ pressed }) => ({ gap: 5, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <Icon name="chatbubbles-outline" size={16} color={c.accent} style={{ marginTop: 2 }} />
        <Text numberOfLines={2} style={[s.cardTitle, { flex: 1, fontSize: 15, lineHeight: 20 }]}>{post.title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Thread options" onPress={() => onMenu(post)} hitSlop={10} style={{ width: 28, height: 22, alignItems: "flex-end", justifyContent: "center" }}>
          <Icon name="ellipsis-horizontal" size={18} color={c.muted} />
        </Pressable>
      </View>
      {!!preview && <Text numberOfLines={2} style={[s.small, { fontSize: 13, lineHeight: 18 }]}>{preview}</Text>}
    </Pressable>
    {(post.categories.length > 0 || post.media.length > 0) && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {post.media.slice(0, 2).map((media) => <Pressable key={`m${media.id}`} accessibilityRole="link" accessibilityLabel={`Open ${media.title}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(media.id) } })}
        style={({ pressed }) => ({ maxWidth: "100%", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11, backgroundColor: c.accentSoft, opacity: pressed ? 0.7 : 1 })}>
        <Text numberOfLines={1} style={{ color: c.accent, fontSize: 11, fontWeight: "800" }}>{media.title}</Text>
      </Pressable>)}
      {post.categories.map((category) => <View key={category} style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 11, backgroundColor: c.surface }}>
        <Text style={{ color: c.muted, fontSize: 11, fontWeight: "700" }}>{category}</Text>
      </View>)}
    </View>}
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 }}>
      <Pressable accessibilityRole="link" accessibilityLabel={`Open ${last.name}'s profile`} onPress={() => openProfile(last)} hitSlop={4}>
        <UserAvatar userId={last.id} url={last.avatar} name={last.name} size={22} />
      </Pressable>
      <Text numberOfLines={1} style={[s.small, { flex: 1, fontSize: 12 }]}>
        <Text style={{ color: c.text, fontWeight: "700" }} onPress={() => openProfile(last)}>{last.name}</Text>
        {" "}{t(post.replyUser ? "replied" : "posted")}{" "}{timeAgo(post.createdAt, now, t)}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name="eye-outline" size={15} color={c.muted} /><Text style={[s.small, { fontSize: 12 }]}>{compactCount.format(post.viewCount)}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name="chatbubble-outline" size={15} color={c.muted} /><Text style={[s.small, { fontSize: 12 }]}>{compactCount.format(post.replyCount)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={post.liked ? "Unlike thread" : "Like thread"} accessibilityState={{ selected: post.liked }} onPress={() => onLike(post)} hitSlop={8} style={{ minHeight: 32, flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name={post.liked ? "heart" : "heart-outline"} size={16} color={post.liked ? c.accent : c.muted} />
        {post.likeCount > 0 && <Text style={[s.small, { fontSize: 12 }]}>{compactCount.format(post.likeCount)}</Text>}
      </Pressable>
    </View>
  </View>;
});

/**
 * AniList's API has no way to file a report, so reporting opens the item's AniList page, where its menu has Report.
 * The dialog says so first, so the browser opening is not a surprise.
 */
export function reportOnAniList(url: string, what: string) {
  showDialog(`Report this ${what} on AniList`, `AniList handles reports. Its page for this ${what} opens next; use its menu (⋯) and choose Report. To stop seeing someone here, use Hide.`, [
    { text: "Cancel", style: "cancel" },
    { text: "Open AniList", onPress: () => { void Linking.openURL(url).catch(() => undefined); } },
  ]);
}

/** The "…" menu for a post: delete your own; hide someone else; open or share on AniList. */
export function PostMenu({ post, viewerId, onClose, onDelete, onHide }: {
  post: FeedPost | null;
  viewerId: string | null;
  onClose: () => void;
  onDelete: (post: FeedPost) => void;
  onHide: (post: FeedPost) => void;
}) {
  const t = useStrings();
  const [shown, setShown] = useState<FeedPost | null>(null);
  if (post && post !== shown) setShown(post);
  const target = post ?? shown;
  const mine = Boolean(target && viewerId && (target.user.id === viewerId || (target.kind === "message" && target.recipient.id === viewerId)));
  const items: ActionSheetItem[] = !target ? [] : [
    ...(translator && target.kind !== "thread" && (target.kind !== "list" || target.authorNote) ? [{ label: t("Translate with Google"), icon: "globe-outline" as const, onPress: () => requestTranslation(target.id) }] : []),
    ...(target.siteUrl ? [
      { label: t("Share"), icon: "share-social-outline" as const, onPress: () => { void Share.share({ message: target.siteUrl! }); } },
      { label: t("Open on AniList"), icon: "open-outline" as const, onPress: () => { void Linking.openURL(target.siteUrl!).catch(() => undefined); } },
    ] : []),
    ...(mine && target.kind !== "thread" ? [{ label: t("Delete"), icon: "trash-outline" as const, destructive: true, onPress: () => onDelete(target) }] : []),
    ...(!mine && target.siteUrl ? [{ label: t("Report on AniList"), icon: "flag-outline" as const, onPress: () => reportOnAniList(target.siteUrl!, target.kind === "thread" ? "thread" : "post") }] : []),
    ...(!mine && viewerId && target.user.id !== viewerId ? [{ label: `Hide ${target.user.name}`, icon: "eye-off-outline" as const, destructive: true, onPress: () => onHide(target) }] : []),
  ];
  return <ActionSheet visible={Boolean(post)} title={target ? postSummary(target, t).slice(0, 80) : undefined} items={items} onClose={onClose} />;
}
