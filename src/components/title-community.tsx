import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import type { MediaKind } from "../data/anime";
import { rememberThread, type FollowingEntry, type TitleCommunity } from "../data/anilist/forum";
import type { ThreadPost } from "../data/anilist/activity";
import { isBlocked } from "../data/blocks";
import { useStrings } from "../data/languages";
import { displayScore, spokenScore, useScoreFormat } from "../data/score-format";
import { timeAgo } from "../data/time-ago";
import { Icon, useUI } from "../design/ui";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { UserAvatar } from "./user-avatar";

const SHOWN_FOLLOWING = 5;
const STATUS_WORDS: Record<FollowingEntry["status"], [anime: string, manga: string]> = {
  CURRENT: ["Watching", "Reading"], PLANNING: ["Planning", "Planning"], COMPLETED: ["Completed", "Completed"],
  DROPPED: ["Dropped", "Dropped"], PAUSED: ["Paused", "Paused"], REPEATING: ["Rewatching", "Rereading"],
};

/** The people you follow who have this title on their list: their status, progress and rating. Hidden when none do. */
export function TitleFollowing({ entries, kind }: { entries: readonly FollowingEntry[]; kind: MediaKind }) {
  const t = useStrings();
  const { c, s } = useUI();
  const format = useScoreFormat();
  const [open, setOpen] = useState(false);
  const people = entries.filter((entry) => !isBlocked(entry.user.id));
  if (!people.length) return null;
  const shown = open ? people : people.slice(0, SHOWN_FOLLOWING);
  return <View style={{ gap: 8 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>{t("Following")}</Text>
    {shown.map((entry) => {
      const status = t(STATUS_WORDS[entry.status][kind === "manga" ? 1 : 0]);
      const progress = entry.progress > 0 && entry.status !== "COMPLETED" && entry.status !== "PLANNING" ? `${kind === "manga" ? "Ch" : "Ep"} ${entry.progress}` : "";
      return <Pressable key={entry.user.id} accessibilityRole="link"
        accessibilityLabel={`${entry.user.name}, ${status}${progress ? `, ${progress}` : ""}${entry.score != null ? `, rated ${spokenScore(entry.score, format)}` : ""}`}
        onPress={() => router.push({ pathname: "/profile/[id]", params: { id: entry.user.id } })}
        style={({ pressed }) => ({ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
        <UserAvatar url={entry.user.avatar} userId={entry.user.id} name={entry.user.name} size={32} />
        <Text numberOfLines={1} style={[s.cardTitle, { flex: 1, fontSize: 14 }]}>{entry.user.name}</Text>
        <Text numberOfLines={1} style={[s.small, { color: c.text }]}>{progress ? `${status} · ${progress}` : status}</Text>
        <Text style={{ minWidth: 34, textAlign: "right", color: entry.score != null ? c.accent : c.muted, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{entry.score != null ? displayScore(entry.score, format) : "—"}</Text>
      </Pressable>;
    })}
    {people.length > SHOWN_FOLLOWING && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)} style={{ minHeight: 40, justifyContent: "center" }}>
      <Text style={s.link}>{open ? t("Show less") : t("Show all ({n})").replace("{n}", String(people.length))}</Text>
    </Pressable>}
  </View>;
}

/** This title's forum threads, pinned first, then by latest reply. Each opens in the app's thread view. */
export function TitleThreads({ community, loading, error, mediaId, title, active }: { community: TitleCommunity | null; loading: boolean; error: boolean; mediaId: number; title: string; active: boolean }) {
  const t = useStrings();
  const { s } = useUI();
  // "Replied 3h ago" counts from when the page opened.
  const [now] = useState(Date.now);
  const threads = (community?.threads ?? []).filter((thread) => !isBlocked(thread.user.id));
  return <View style={{ gap: 10 }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t("Threads")}</Text>
      <Pressable accessibilityRole="link" accessibilityLabel={`All ${title} threads on AniList`} hitSlop={8}
        onPress={() => { void Linking.openURL(`https://anilist.co/forum/recent?media=${mediaId}`).catch(() => undefined); }} style={{ minHeight: 40, justifyContent: "center" }}>
        <Text style={s.link}>{t("All threads")}</Text>
      </Pressable>
    </View>
    {loading && !community ? <LoadingGroup label="Loading threads" active={active} style={{ gap: 10 }}>
      {[0, 1].map((index) => <SkeletonBlock key={index} style={{ height: 78, borderRadius: 14 }} />)}
    </LoadingGroup>
      : error && !community ? <Text style={s.small}>{t("Threads are unavailable right now.")}</Text>
        : threads.length ? threads.map((thread) => <ThreadRow key={thread.id} thread={thread} now={now} />)
          : <Text style={s.small}>{t("No threads about this title yet.")}</Text>}
  </View>;
}

function ThreadRow({ thread, now }: { thread: ThreadPost; now: number }) {
  const t = useStrings();
  const { c, s } = useUI();
  const who = thread.replyUser ?? thread.user;
  const when = timeAgo(thread.createdAt, now, t);
  const action = thread.replyUser ? t("replied") : t("posted");
  return <Pressable accessibilityRole="link"
    accessibilityLabel={`${thread.title}. ${who.name} ${action} ${when}. ${thread.viewCount} views, ${thread.replyCount} replies${thread.categories.length ? `. ${thread.categories.join(", ")}` : ""}`}
    onPress={() => { rememberThread(thread); router.push({ pathname: "/forum/[id]", params: { id: thread.id } } as never); }}
    style={({ pressed }) => ({ padding: 14, gap: 10, borderRadius: 14, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
      <Text numberOfLines={2} style={[s.cardTitle, { flex: 1, fontSize: 14, lineHeight: 19 }]}>{thread.title}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Icon name="eye-outline" size={13} color={c.muted} /><Text style={[s.small, { fontSize: 11 }]}>{thread.viewCount.toLocaleString()}</Text></View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Icon name="chatbubbles-outline" size={13} color={c.muted} /><Text style={[s.small, { fontSize: 11 }]}>{thread.replyCount.toLocaleString()}</Text></View>
      </View>
    </View>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <UserAvatar url={who.avatar} userId={who.id} name={who.name} size={22} />
      <Text numberOfLines={1} style={[s.small, { flex: 1, fontSize: 12 }]}><Text style={{ color: c.link ?? c.accent, fontWeight: "700" }}>{who.name}</Text> {action} {when}</Text>
      {thread.categories.slice(0, 1).map((category) => <View key={category} style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: c.accentSoft }}>
        <Text style={{ color: c.accent, fontSize: 11, fontWeight: "800" }}>{category.toLowerCase()}</Text>
      </View>)}
    </View>
  </Pressable>;
}
