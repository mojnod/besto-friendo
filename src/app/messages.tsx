import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { AniListText, plainAniListText } from "../components/anilist-text";
import { InlineSpinner } from "../components/loading-spinner";
import { PostComposer } from "../components/post-composer";
import { openConversation } from "../components/private-message";
import { ScreenHeader } from "../components/screen-header";
import { UserAvatar } from "../components/user-avatar";
import { searchUsers, type FeedUser, type MessagePost } from "../data/anilist/activity";
import { showDialog } from "../design/dialog";
import { deletePrivate, fetchMail, mailItems, sendPrivate, type MailItem, type MailPage } from "../data/anilist/private-messages";
import { isBlocked, useBlockedUsers } from "../data/blocks";
import { useStrings } from "../data/languages";
import { currentUserId, onSessionChange } from "../data/session";
import { timeAgo } from "../data/time-ago";
import { Icon, useUI } from "../design/ui";

export default function Messages() {
  const viewer = useSyncExternalStore(onSessionChange, currentUserId, currentUserId);
  const { peer, anchor } = useLocalSearchParams<{ peer?: string; anchor?: string }>();
  const { c, s } = useUI();
  const t = useStrings();
  useBlockedUsers();
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
    {viewer && !isBlocked(peer)
      ? <Mailbox key={viewer + ":" + (peer ?? "")} viewer={viewer} peer={peer} anchor={anchor} />
      : <><ScreenHeader title="Messages" /><Text style={[s.body, { padding: 20 }]}>{t(viewer ? "Conversation unavailable" : "Sign in with AniList to view private messages.")}</Text></>}
  </SafeAreaView>;
}

function Mailbox({ viewer, peer, anchor }: { viewer: string; peer?: string; anchor?: string }) {
  const { c, s } = useUI();
  const t = useStrings();
  const [mail, setMail] = useState<MailPage>();
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string>();
  const retryPage = useRef(1);
  const [sending, setSending] = useState(false);
  const [parent, setParent] = useState<MessagePost>();
  const list = useRef<FlatList<MailItem>>(null);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async (page = 1) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(undefined);
    retryPage.current = page;
    try {
      const next = await fetchMail(viewer, peer, page, controller.signal, anchor);
      if (controller.signal.aborted) return;
      if (next.partial) setFailed(next.threads.length ? "Some messages are unavailable. Retry" : "History unavailable. Retry");
      setMail(prev => {
        if (!prev || (page === 1 && !next.partial)) return next;
        const merged = new Map(prev.threads.map(row => [row.root.id, row]));
        for (const row of next.threads) merged.set(row.root.id, row);
        return { ...next, threads: [...merged.values()] };
      });
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (!controller.signal.aborted) setFailed(status === 429 ? "AniList is busy. Try again shortly." : status === 0 || status === 408 ? "Check your connection and retry" : "Could not load messages. Retry");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [viewer, peer, anchor]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => request.current?.abort();
  }, [load]));
  const items = mailItems(mail?.threads ?? [], !peer);

  async function send(text: string) {
    if (!peer || mail?.peer?.id !== peer || sending) throw new Error(t("Conversation unavailable"));
    setSending(true);
    request.current?.abort();
    setLoading(false);
    try {
      const thread = await sendPrivate(viewer, peer, text, parent?.id).catch(() => {
        throw new Error(t("Could not send. Check the conversation before retrying."));
      });
      if (!thread) throw new Error(t("Delivery unconfirmed. Refresh before retrying."));
      setMail(prev => prev && { ...prev, threads: [thread, ...prev.threads.filter(row => row.root.id !== thread.root.id)] });
      setParent(undefined);
      setFailed(undefined);
      requestAnimationFrame(() => list.current?.scrollToOffset({ offset: 0, animated: true }));
    } finally { setSending(false); }
  }

  function confirmDelete(item: MailItem) {
    if (!peer || sending || item.entry.user.id !== viewer) return;
    const entry = item.entry;
    const isReply = "activityId" in entry;
    showDialog(t(isReply ? "Delete this reply?" : "Delete this private message?"),
      t(isReply ? "This will permanently delete your reply from AniList." : "This removes the message from AniList for both people. Replies may become unavailable."), [
        { text: t("Cancel"), style: "cancel" },
        { text: t("Delete"), style: "destructive", onPress: () => {
          request.current?.abort();
          setLoading(false);
          setSending(true);
          void deletePrivate(viewer, peer, item).then(() => {
            setMail(prev => prev && { ...prev, threads: prev.threads.flatMap(thread => {
              if (thread.root.id !== item.thread.root.id) return [thread];
              if (!isReply) return [];
              return [{ ...thread, replies: thread.replies.filter(reply => reply.id !== entry.id),
                root: { ...thread.root, replyCount: Math.max(0, thread.root.replyCount - 1) } }];
            }) });
            if (!isReply && parent?.id === entry.id) setParent(undefined);
          }).catch(() => showDialog(t("Deletion failed"), t("Refresh the conversation and try again."), [{ text: t("OK") }]))
            .finally(() => setSending(false));
        } },
      ]);
  }

  const recipient = mail?.peer;
  const header = searching ? "New message" : "Messages";
  return <>
    {recipient ? <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, minHeight: 54 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("Back")} onPress={() => router.canGoBack() ? router.back() : router.replace("/messages")} style={{ padding: 12 }}><Icon name="arrow-back" size={24} /></Pressable>
      <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/profile/[id]", params: { id: recipient.id } })} style={{ flex: 1, flexDirection: "row", gap: 10, alignItems: "center" }}>
        <UserAvatar name={recipient.name} url={recipient.avatar} size={34} />
        <Text accessibilityRole="header" numberOfLines={1} style={[s.cardTitle, { flex: 1 }]}>{recipient.name}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t("Private messages")} onPress={() => router.navigate("/messages")} style={{ padding: 12 }}><Icon name="mail-outline" size={22} /></Pressable>
    </View> : <ScreenHeader title={header} onBack={searching ? () => setSearching(false) : undefined} right={!peer && !searching &&
      <Pressable accessibilityRole="button" accessibilityLabel={t("New message")} onPress={() => setSearching(true)} style={{ padding: 12 }}><Icon name="create-outline" size={24} /></Pressable>} />}
    {searching ? <Recipients viewer={viewer} onSelect={id => { setSearching(false); openConversation(id); }} />
    : <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <FlatList ref={list} data={items} inverted={!!peer && items.length > 0} keyExtractor={item => item.key}
        contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 8 }} keyboardShouldPersistTaps="handled"
        refreshing={loading && !!mail} onRefresh={sending ? undefined : () => void load()}
        renderItem={({ item }) => peer
          ? <Bubble item={item} viewer={viewer} onDelete={sending ? undefined : confirmDelete} reply={sending ? undefined : setParent} />
          : <InboxRow item={item} viewer={viewer} />}
        ListEmptyComponent={!loading && !failed ? <Text style={[s.small, { paddingVertical: 20, textAlign: "center" }]}>
          {t(mail?.more ? "No private messages on this page." : peer ? "Start a private conversation." : "No private messages yet.")}
        </Text> : null}
        ListFooterComponent={loading ? <InlineSpinner color={c.accent} /> : failed || mail?.more ?
          <Pressable accessibilityRole="button" disabled={sending} onPress={() => void load(failed ? retryPage.current : (mail?.page ?? 0) + 1)} style={{ paddingVertical: 16 }}>
            <Text style={[s.link, { textAlign: "center" }]}>{t(failed ?? "Load older messages")}</Text>
          </Pressable> : null} />
      {recipient && <View style={{ borderTopWidth: 1, borderColor: c.border, paddingHorizontal: 14, paddingBottom: 8, maxHeight: "65%" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 38 }}>
          <Icon name="lock-closed-outline" size={14} color={c.muted} />
          <Text numberOfLines={1} style={[s.small, { flex: 1 }]}>{parent ? t("Reply") + " · " + plainAniListText(parent.text) : t("New private message")}</Text>
          {parent && <Pressable accessibilityRole="button" disabled={sending} onPress={() => setParent(undefined)} style={{ padding: 8 }}><Text style={s.link}>{t("New message")}</Text></Pressable>}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
          <PostComposer compact placeholder={parent ? "Write a private reply" : "New private message"} submitLabel={parent ? "Reply" : "Send privately"} onSubmit={send} />
        </ScrollView>
      </View>}
    </KeyboardAvoidingView>}
  </>;
}

function InboxRow({ item: { entry, thread }, viewer }: { item: MailItem; viewer: string }) {
  const { s, c } = useUI();
  const t = useStrings();
  const { peer } = thread;
  return <Pressable accessibilityRole="button" onPress={() => openConversation(peer.id, thread.root.id)}
    style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, opacity: pressed ? 0.65 : 1, borderBottomWidth: 0.5, borderColor: c.border })}>
    <UserAvatar name={peer.name} url={peer.avatar} size={48} />
    <View style={{ flex: 1, gap: 4 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Text style={[s.cardTitle, { flex: 1 }]} numberOfLines={1}>{peer.name}</Text>
        <Text style={s.small}>{timeAgo(entry.createdAt, undefined, t)}</Text>
      </View>
      <Text style={s.small} numberOfLines={2}>{entry.user.id === viewer && t("You") + " · "}{"activityId" in entry && t("Reply") + " · "}{plainAniListText(entry.text)}</Text>
    </View>
  </Pressable>;
}

function Bubble({ item, viewer, reply, onDelete }: { item: MailItem; onDelete?: (item: MailItem) => void; viewer: string; reply?: (post: MessagePost) => void }) {
  const { s, c } = useUI();
  const t = useStrings();
  const { thread, entry } = item;
  const mine = entry.user.id === viewer;
  return <View style={{ alignSelf: mine ? "flex-end" : "flex-start", width: "88%", marginVertical: 5, gap: 4 }}>
    <View style={{ borderRadius: 17, padding: 12, backgroundColor: mine ? c.accentSoft : c.surface }}>
      {"activityId" in entry && <Text numberOfLines={2} style={[s.small, { borderLeftWidth: 2, borderColor: c.accent, paddingLeft: 8, marginBottom: 8 }]}>{thread.root.user.name} · {plainAniListText(thread.root.text)}</Text>}
      <AniListText source={entry.text} names={[thread.root.user.name, thread.root.recipient.name]} style={s.body} />
    </View>
    <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", alignItems: "center", gap: 14, paddingHorizontal: 6 }}>
      <Text style={s.small}>{timeAgo(entry.createdAt, undefined, t)}</Text>
      {mine && <Pressable accessibilityRole="button" accessibilityLabel={t("Delete")} disabled={!onDelete} hitSlop={6} onPress={() => onDelete?.(item)} style={{ padding: 5 }}><Icon name="trash-outline" size={16} color={c.muted} /></Pressable>}
      {!thread.locked && <Pressable accessibilityRole="button" disabled={!reply} hitSlop={6} onPress={() => reply?.(thread.root)} style={{ paddingVertical: 5 }}><Text style={s.link}>{t("Reply")}</Text></Pressable>}
    </View>
  </View>;
}

function Recipients({ viewer, onSelect }: { viewer: string; onSelect: (id: string) => void }) {
  const { s, c } = useUI();
  const t = useStrings();
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<FeedUser[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      if (!query.trim()) return;
      void searchUsers(query, 1, request.signal).then(result => {
        if (!request.signal.aborted) setUsers(result.users);
      }).catch(() => { if (!request.signal.aborted) setFailed(true); })
        .finally(() => { if (!request.signal.aborted) setLoading(false); });
    }, 350);
    return () => { request.abort(); clearTimeout(timer); };
  }, [query]);
  return <View style={{ flex: 1, paddingHorizontal: 16 }}>
    <TextInput autoFocus autoCapitalize="none" autoCorrect={false} placeholder={t("Search users")} accessibilityLabel={t("Search users")} placeholderTextColor={c.muted}
      value={query} onChangeText={value => { setUsers([]); setFailed(false); setLoading(!!value.trim()); setQuery(value); }}
      style={[s.body, { backgroundColor: c.surface, padding: 12, borderRadius: 14 }]} />
    <FlatList data={users.filter(user => user.id !== viewer && !isBlocked(user.id))} keyExtractor={user => user.id} keyboardShouldPersistTaps="handled"
      ListEmptyComponent={loading ? <InlineSpinner /> : query.trim() ? <Text style={s.small}>{t(failed ? "Search unavailable" : "No members found")}</Text> : null}
      renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => onSelect(item.id)} style={{ flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 12 }}>
        <UserAvatar name={item.name} url={item.avatar} size={38} /><Text style={s.cardTitle}>{item.name}</Text>
      </Pressable>} />
  </View>;
}
