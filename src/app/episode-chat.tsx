import { useStrings } from "../data/languages";
import { useDiscussionComposer } from "../components/use-discussion-composer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Icon, useUI } from "../design/ui";
import { currentUserId } from "../data/auth";
import { deleteReply, toggleLike } from "../data/anilist/activity";
import { cachedMedia, getOneMedia } from "../data/anilist/media-cache";
import { wordsFor } from "../data/media-words";
import type { Anime } from "../data/anime";
import { isBlocked, useBlockedUsers } from "../data/blocks";
import { findOwnActivity, loadEpisodeChatPage, loadEpisodeWindow, sendEpisodeMessage, sortEpisodeMessages, withoutEpisodeTag, type EpisodeMessage, type EpisodeWindow } from "../data/episode-chat";
import { messageOf } from "../data/error-message";
import { getCachedQuickLogLibrary } from "../data/quick-log";
import { timeAgo } from "../data/time-ago";
import { useNoticeActions } from "../data/app-data";
import { invalidateFeeds } from "../data/feed-cache";
import { showDialog } from "../design/dialog";
import { openProfile } from "../components/post-card";
import { PostComposer } from "../components/post-composer";
import { AniListText } from "../components/anilist-text";
import { LikeCount } from "../components/likes-sheet";
import { UserAvatar } from "../components/user-avatar";
import { PostSkeleton } from "../components/home-skeletons";
import { ScreenHeader } from "../components/screen-header";
import { InlineSpinner } from "../components/loading-spinner";
import { EpisodeForum } from "../components/episode-forum";
import { findEpisodeThread, type EpisodeThread } from "../data/anilist/forum";

/** Pages read on open. Each is one AniList request of 50 activities; more load on request. */
const FIRST_PAGES = 2;

type Load = { key: string; status: "loading" | "ready" | "error"; messages: EpisodeMessage[]; window: EpisodeWindow | null; scanned: number; page: number; hasMore: boolean; more: boolean };
const EMPTY: Load = { key: "", status: "loading", messages: [], window: null, scanned: 0, page: 0, hasMore: false, more: false };

/** The latest episode out: from the schedule while airing, else the episode count. */
function latestEpisode(anime: Anime | null): number {
  if (!anime) return 0;
  if (anime.nextEpisode) return Math.max(0, anime.nextEpisode.episode - 1);
  return anime.episodes || anime.watched || 0;
}

/**
 * Talk about an episode or chapter on AniList. Two places hold it:
 *   - the forum's episode thread ("[Spoilers] Show - Episode 10 Discussion"), opened first when there is one;
 *   - "Watchers" or "Readers": replies on members' list updates for this show that belong to this episode
 *     (data/episode-chat.ts says how). Messages sent there are replies tagged "Ep N" or "Ch N".
 * Both are AniList's own, so they show on anilist.co too.
 */
export default function EpisodeChat() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { showNotice } = useNoticeActions();
  useBlockedUsers();
  const params = useLocalSearchParams<{ animeId?: string; episode?: string; kind?: string }>();
  const animeId = Number(params.animeId);
  const [anime, setAnime] = useState<Anime | null>(() => cachedMedia(animeId));
  const [episode, setEpisode] = useState(() => Math.max(1, Number(params.episode) || 1));
  const [following, setFollowing] = useState(false);
  const [order, setOrder] = useState<"recent" | "top">("recent");
  const [loaded, setLoad] = useState<Load>(EMPTY);
  const [revealed, setRevealed] = useState<number | null>(null);
  const composer = useDiscussionComposer();
  const [replyTo, setReplyTo] = useState<EpisodeMessage | null>(null);
  const [own, setOwn] = useState<{ id: string } | null | undefined>(undefined);
  // The forum thread for this episode (undefined while looking), and which view the member picked, if any.
  const [thread, setThread] = useState<{ episode: number; value: EpisodeThread | null } | null>(null);
  const [picked, setPicked] = useState<"forum" | "watchers" | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const viewerId = currentUserId();
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    if (!anime || anime.id !== animeId) void getOneMedia(animeId).then((found) => { if (active && found) setAnime(found); }).catch(() => undefined);
    return () => { active = false; };
  }, [anime, animeId]);

  const entry = viewerId ? getCachedQuickLogLibrary(viewerId)?.find((row) => row.id === animeId) ?? null : null;
  const watched = entry?.watched ?? 0;
  const kind = anime?.kind ?? entry?.kind ?? (params.kind === "manga" ? "manga" : "anime");
  const manga = kind === "manga";
  const { unit, Unit } = wordsFor(kind);
  const [jump, setJump] = useState<string | null>(null);
  const chapterCount = anime?.episodes || entry?.episodes;
  const latest = manga ? (chapterCount || 9999) : Math.max(latestEpisode(anime), episode);
  const spoilerGate = Boolean(viewerId) && watched < episode && revealed !== episode && entry?.status !== "completed";

  // The member's own update for this show: the thread their messages go on.
  useEffect(() => {
    if (!viewerId) return;
    const controller = new AbortController();
    void findOwnActivity(viewerId, animeId, controller.signal).then((found) => { if (!controller.signal.aborted) setOwn(found); }, () => { if (!controller.signal.aborted) setOwn(null); });
    return () => controller.abort();
  }, [viewerId, animeId, watched]);

  useEffect(() => {
    if (!Number.isFinite(animeId)) return;
    const controller = new AbortController();
    void findEpisodeThread(animeId, episode, controller.signal, kind).then(
      (value) => { if (!controller.signal.aborted) setThread({ episode, value }); },
      () => { if (!controller.signal.aborted) setThread({ episode, value: null }); },
    );
    return () => controller.abort();
  }, [animeId, episode, kind]);
  const episodeThread = thread?.episode === episode ? thread.value : undefined;
  const source: "forum" | "watchers" | "deciding" = picked === "watchers" || episodeThread === null ? "watchers" : episodeThread ? "forum" : "deciding";

  // A load belongs to one episode and audience; a different one shows as loading until its own answer arrives.
  const loadKey = `${kind}:${animeId}:${episode}:${following}`;
  const load = loaded.key === loadKey ? loaded : EMPTY;
  /** Reads pages from AniList into a load; sets no state, so the effect and the buttons decide what to do with it. */
  const collectPages = useCallback(async (from: number, count: number, base: Load, signal: AbortSignal): Promise<Load> => {
    const window = kind === "manga" ? null : from === 1 ? await loadEpisodeWindow(animeId, episode, signal).catch(() => null) : base.window;
    let next: Load = { ...base, key: loadKey, window };
    for (let page = from; page < from + count; page += 1) {
      const result = await loadEpisodeChatPage(animeId, episode, { page, following, window, signal, kind });
      const seen = new Set(next.messages.map((row) => row.id));
      next = { ...next, messages: [...next.messages, ...result.messages.filter((row) => !seen.has(row.id))], scanned: next.scanned + result.scanned, page, hasMore: result.hasMore };
      if (!result.hasMore) break;
    }
    return { ...next, status: "ready", more: false };
  }, [animeId, episode, following, loadKey, kind]);

  function fetchPages(from: number, count: number, base: Load) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    void collectPages(from, count, base, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setLoad(next); setNow(Date.now());
    }, (cause: unknown) => {
      if (controller.signal.aborted) return;
      setLoad((current) => ({ ...current, key: loadKey, status: current.messages.length ? "ready" : "error", more: false }));
      if (base.messages.length) showNotice(messageOf(cause, "More messages could not be loaded."));
    });
  }

  useEffect(() => {
    if (spoilerGate || source !== "watchers" || !Number.isFinite(animeId)) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    void collectPages(1, FIRST_PAGES, EMPTY, controller.signal).then(
      (next) => { if (!controller.signal.aborted) { setLoad(next); setNow(Date.now()); } },
      () => { if (!controller.signal.aborted) setLoad({ ...EMPTY, key: loadKey, status: "error" }); },
    );
    return () => controller.abort();
  }, [collectPages, spoilerGate, animeId, source, loadKey]);

  const messages = useMemo(() => sortEpisodeMessages(load.messages.filter((row) => !isBlocked(row.user.id) && !isBlocked(row.thread.owner.id)), order), [load.messages, order]);

  function change(id: string, patch: Partial<EpisodeMessage>) {
    setLoad((current) => ({ ...current, messages: current.messages.map((row) => row.id === id ? { ...row, ...patch } : row) }));
  }

  function like(row: EpisodeMessage) {
    if (!viewerId) { showNotice("Sign in with AniList to like messages."); return; }
    const liked = !row.liked;
    change(row.id, { liked, likeCount: Math.max(0, row.likeCount + (liked ? 1 : -1)) });
    void toggleLike(row.id, "ACTIVITY_REPLY").then((result) => change(row.id, result), (cause: unknown) => {
      change(row.id, { liked: row.liked, likeCount: row.likeCount });
      showNotice(messageOf(cause, "Your like could not be saved."));
    });
  }

  function remove(row: EpisodeMessage) {
    showDialog("Delete this message?", "It will be deleted from AniList.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        void deleteReply(row.id).then(() => {
          setLoad((current) => ({ ...current, messages: current.messages.filter((item) => item.id !== row.id) }));
          invalidateFeeds();
        }, (cause: unknown) => showNotice(messageOf(cause, "The message could not be deleted.")));
      } },
    ]);
  }

  async function send(text: string) {
    const target = replyTo?.thread ?? (own ? { activityId: own.id, owner: { id: viewerId ?? "", name: "", avatar: null }, progress: null } : null);
    if (!target) throw new Error(`Log ${unit} ${episode} first. Messages are replies on your AniList update.`);
    const body = replyTo && replyTo.user.id !== viewerId && !text.includes(`@${replyTo.user.name}`) ? `@${replyTo.user.name} ${text}` : text;
    const saved = await sendEpisodeMessage(target.activityId, episode, body, kind);
    setLoad((current) => current.key === loadKey ? { ...current, messages: [{ ...saved, episode, thread: target }, ...current.messages] } : current);
    setReplyTo((current) => current === replyTo ? null : current);
    invalidateFeeds();
  }

  function go(next: number) {
    if (!Number.isInteger(next) || next < 1 || next > latest) return;
    setJump(null);
    if (next === episode) return;
    setReplyTo(null);
    setPicked(null);
    setEpisode(next);
  }

  const chip = (label: string, selected: boolean, onPress: () => void) =>
    <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 34, paddingHorizontal: 12, borderRadius: 17, justifyContent: "center", backgroundColor: selected ? c.accentSoft : "transparent", borderWidth: 1, borderColor: selected ? c.accent : c.border, opacity: pressed ? 0.75 : 1 })}>
      <Text style={{ color: selected ? c.accent : c.text, fontWeight: "700", fontSize: 13 }}>{label}</Text>
    </Pressable>;

  const header = <View style={{ gap: 12, paddingTop: 4, paddingBottom: 8 }}>
    {!!anime && <Text numberOfLines={1} style={[s.small, { textAlign: "center" }]}>{anime.title}</Text>}
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Previous ${unit}`} disabled={episode <= 1} onPress={() => go(episode - 1)} hitSlop={8} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: episode <= 1 ? 0.3 : 1 }}><Icon name="chevron-back" size={22} /></Pressable>
      {manga ? <Pressable accessibilityRole="button" accessibilityLabel={`Chapter ${episode}, jump to chapter`} onPress={() => setJump(jump === null ? String(episode) : null)}
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text style={[s.title, { fontSize: 22 }]}>Chapter {episode}</Text>
        <Icon name={jump === null ? "chevron-down" : "chevron-up"} size={16} color={c.muted} />
      </Pressable> : <Text accessibilityRole="header" style={[s.title, { fontSize: 22, minWidth: 130, textAlign: "center" }]}>Episode {episode}</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel={`Next ${unit}`} disabled={episode >= latest} onPress={() => go(episode + 1)} hitSlop={8} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: episode >= latest ? 0.3 : 1 }}><Icon name="chevron-forward" size={22} /></Pressable>
    </View>
    {manga && jump !== null && <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
      <TextInput accessibilityLabel="Chapter number" autoFocus selectTextOnFocus keyboardType="number-pad" returnKeyType="go"
        value={jump} placeholder={!chapterCount ? "Chapter number" : `Chapter 1–${latest}`} placeholderTextColor={c.muted}
        onChangeText={(text) => { if (/^\d{0,4}$/.test(text)) setJump(text); }} onSubmitEditing={() => go(Number(jump))}
        style={{ flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: c.surface, color: c.text, paddingHorizontal: 12 }} />
      <Button title="Go" disabled={Number(jump) < 1 || Number(jump) > latest} onPress={() => go(Number(jump))} />
    </View>}
    {!spoilerGate && episodeThread && <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 8 }}>
      {chip("Forum Thread", source === "forum", () => setPicked("forum"))}
      {chip(manga ? "Readers" : "Watchers", source === "watchers", () => setPicked("watchers"))}
    </View>}
    {!spoilerGate && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {source === "watchers" && <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 8 }}>
        {chip("Everyone", !following, () => setFollowing(false))}
        {!!viewerId && chip("Following", following, () => setFollowing(true))}
      </View>}
      <View style={{ flex: 1 }} />
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 8 }}>
        {chip("Recent", order === "recent", () => setOrder("recent"))}
        {chip("Top", order === "top", () => setOrder("top"))}
      </View>
    </View>}
  </View>;

  const footer = load.status !== "ready" ? null : <View style={{ gap: 10, paddingVertical: 16 }}>
    {load.hasMore && <Pressable accessibilityRole="button" disabled={load.more} onPress={() => { setLoad((current) => ({ ...current, more: true })); void fetchPages(load.page + 1, 1, load); }} style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}>
      {load.more ? <InlineSpinner color={c.accent} /> : <Text style={s.link}>Look for More Messages</Text>}
    </Pressable>}
    <Text style={[s.small, { textAlign: "center" }]}>
      {load.window
        ? `From replies on ${load.scanned.toLocaleString()} AniList updates for this show, written in the week episode ${episode} aired or tagged "Ep ${episode}".`
        : `From replies on ${load.scanned.toLocaleString()} AniList updates for this ${manga ? "manga" : "show"} that are tagged "${manga ? "Ch" : "Ep"} ${episode}".`}
      {" "}Your messages are posted on AniList as replies on your update.
    </Text>
  </View>;

  function renderMessage({ item: row }: { item: EpisodeMessage }) {
    const onOwn = row.thread.owner.id === row.user.id;
    return <View style={{ flexDirection: "row", gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
      <Pressable accessibilityRole="link" accessibilityLabel={`Open ${row.user.name}'s profile`} onPress={() => openProfile(row.user)}>
        <UserAvatar userId={row.user.id} url={row.user.avatar} name={row.user.name} size={34} />
      </Pressable>
      <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text numberOfLines={1} style={[s.cardTitle, { flexShrink: 1, fontSize: 14 }]} onPress={() => openProfile(row.user)}>{row.user.name}</Text>
          <Text style={[s.small, { fontSize: 12 }]}>· {timeAgo(row.createdAt, now, t)}</Text>
          <View style={{ flex: 1 }} />
          {viewerId === row.user.id && <Pressable accessibilityRole="button" accessibilityLabel="Delete your message" onPress={() => remove(row)} hitSlop={8}><Icon name="trash-outline" size={16} color={c.muted} /></Pressable>}
        </View>
        {!onOwn && !!row.thread.owner.name && <Text numberOfLines={1} style={[s.small, { fontSize: 12 }]}>on {row.thread.owner.name}&apos;s update</Text>}
        <AniListText names={[row.user.name]} source={withoutEpisodeTag(row.text, episode, kind)} style={[s.body, { color: c.text, fontSize: 14, lineHeight: 20 }]} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={row.liked ? "Unlike message" : "Like message"} accessibilityState={{ selected: row.liked }} onPress={() => like(row)} hitSlop={8} style={{ minHeight: 28, justifyContent: "center" }}>
              <Icon name={row.liked ? "heart" : "heart-outline"} size={16} color={row.liked ? c.accent : c.muted} />
            </Pressable>
            <LikeCount id={row.id} type="ACTIVITY_REPLY" count={row.likeCount} showLabel={false} compact />
          </View>
          {!!viewerId && <Pressable accessibilityRole="button" accessibilityLabel={`Reply to ${row.user.name}`} onPress={() => { composer.show(); setReplyTo(row); }} hitSlop={8} style={{ minHeight: 28, justifyContent: "center" }}>
            <Text style={[s.small, { fontWeight: "700" }]}>{t("Reply")}</Text>
          </Pressable>}
        </View>
      </View>
    </View>;
  }

  const canPost = Boolean(viewerId) && !spoilerGate && (Boolean(replyTo) || Boolean(own));
  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title={t("Discussion")} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 54 : 0}>
      {!spoilerGate && source === "forum" && episodeThread ? <View style={{ flex: 1, paddingBottom: insets.bottom }}>
        <EpisodeForum key={episodeThread.id} thread={episodeThread} header={header} discussionLabel={`${unit} ${episode}`} order={order} signedIn={Boolean(viewerId)} />
      </View> : !spoilerGate && source === "deciding" ? <View style={{ paddingHorizontal: 16 }}>{header}<PostSkeleton label="Loading discussion" style={{ paddingTop: 12 }} /></View> : <>
      <FlatList {...composer.scroll} removeClippedSubviews={false}
        data={spoilerGate || load.status !== "ready" ? [] : messages}
        keyExtractor={(row) => row.id}
        renderItem={renderMessage}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 + (spoilerGate ? 0 : composer.height), maxWidth: 620, width: "100%", alignSelf: "center" }}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={spoilerGate
          ? <View style={{ gap: 12, padding: 16, borderRadius: 16, backgroundColor: c.surface, marginTop: 8 }}>
            <Text style={s.cardTitle}>You haven&apos;t logged {unit} {episode} yet</Text>
            <Text style={s.small}>{watched ? `You're on ${unit} ${watched}. ` : ""}This chat may spoil it.</Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Button title="Show Anyway" secondary onPress={() => setRevealed(episode)} />
              {watched > 0 && watched < latest && <Button title={`Go to ${Unit} ${watched}`} onPress={() => go(watched)} />}
            </View>
          </View>
          : load.status === "loading" ? <PostSkeleton label="Loading discussion" style={{ paddingTop: 12 }} />
            : load.status === "error" ? <View style={{ gap: 10, paddingTop: 12 }}>
              <Text style={s.body}>The chat could not be loaded from AniList.</Text>
              <Button title={t("Try Again")} secondary onPress={() => { setLoad(EMPTY); void fetchPages(1, FIRST_PAGES, EMPTY); }} />
            </View>
              : <Text style={[s.body, { paddingTop: 12 }]}>{following ? `Nobody you follow has talked about ${unit} ${episode} yet.` : `No one has talked about ${unit} ${episode} yet. Start it off.`}</Text>}
      />
      {!spoilerGate && <View onLayout={composer.onLayout} style={{ position: "absolute", bottom: 0, backgroundColor: c.background, display: composer.hidden ? "none" : "flex", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8 + insets.bottom, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, maxWidth: 620, width: "100%", alignSelf: "center", gap: 8 }}>
        {!!replyTo && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text numberOfLines={1} style={[s.small, { flex: 1 }]}>Replying to {replyTo.user.name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" onPress={() => setReplyTo(null)} hitSlop={8}><Icon name="close" size={18} color={c.muted} /></Pressable>
        </View>}
        {!viewerId ? <Text style={s.small}>Sign in with AniList to join the chat.</Text>
          : canPost ? <PostComposer key={replyTo?.id ?? episode} placeholder={replyTo ? `Reply to ${replyTo.user.name}` : `Talk about ${unit} ${episode}`} submitLabel="Send" compact scrolling={composer.hidden} autoFocus={Boolean(replyTo)} onSubmit={send} />
            : own === undefined ? <View style={{ minHeight: 44, justifyContent: "center", alignItems: "center" }}><InlineSpinner color={c.accent} /></View>
              : <View style={{ gap: 8 }}>
                <Text style={s.small}>Messages are replies on your AniList update for this {manga ? "manga" : "show"}. Log {manga ? "a chapter" : "an episode"} to get one.</Text>
                <Button title={`Log ${Unit}`} icon="add" onPress={() => router.push({ pathname: "/quick-log", params: { id: String(animeId) } })} />
              </View>}
      </View>}
      </>}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
