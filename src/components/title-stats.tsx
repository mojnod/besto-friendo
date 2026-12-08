import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { MediaKind } from "../data/anime";
import type { Ranking, StatusCount, Trailer } from "../data/anime-detail";
import { Icon, useUI } from "../design/ui";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { FadeImage } from "./fade-image";

/** AniList's own colours for the five list statuses, so the bar reads the same as on the site. */
const STATUS_COLORS: Record<StatusCount["status"], string> = {
  CURRENT: "#68D639", COMPLETED: "#02A9FF", PLANNING: "#9256F3", PAUSED: "#F779A4", DROPPED: "#E85D75",
};

export function statusLabel(status: StatusCount["status"], kind: MediaKind): string {
  if (status === "CURRENT") return kind === "manga" ? "Reading" : "Watching";
  return status === "COMPLETED" ? "Completed" : status === "PLANNING" ? "Planning" : status === "PAUSED" ? "Paused" : "Dropped";
}

/** The trailer's thumbnail with a play button. It opens in YouTube (or Dailymotion), so the app needs no video player. */
export function TrailerCard({ trailer, title }: { trailer: Trailer; title: string }) {
  const { c, s } = useUI();
  const [state, setState] = useState<"wait" | "ok" | "fail">(trailer.thumbnail ? "wait" : "fail");
  if (!trailer.url) return null;
  const site = trailer.site === "youtube" ? "YouTube" : "Dailymotion";
  return <View style={{ gap: 12 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>Trailer</Text>
    <Pressable accessibilityRole="link" accessibilityLabel={`Play ${title} trailer`} accessibilityHint={`Opens in ${site}`}
      onPress={() => { void Linking.openURL(trailer.url!).catch(() => undefined); }}
      style={({ pressed }) => ({ aspectRatio: 16 / 9, borderRadius: 12, overflow: "hidden", backgroundColor: c.surface, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1 })}>
      {trailer.thumbnail && state !== "fail" && <FadeImage source={{ uri: trailer.thumbnail }} contentFit="cover" onLoad={() => setState("ok")} onError={() => setState("fail")}
        style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} />}
      {state === "wait" && <SkeletonBlock style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: 0 }} />}
      <View style={{ width: 64, height: 44, borderRadius: 12, backgroundColor: "#000000B3", alignItems: "center", justifyContent: "center" }}>
        <Icon name="play-outline" size={22} color="#FFFFFF" />
      </View>
      <Text style={[s.small, { position: "absolute", right: 10, bottom: 8, color: "#FFFFFF", fontSize: 11, textShadowColor: "#000000", textShadowRadius: 4 }]}>{site}</Text>
    </Pressable>
  </View>;
}

/** Rankings, how many members have it in each status, and AniList's recent activity per day. */
export function TitleStats({ kind, rankings, statusCounts, activity, favourites }: {
  kind: MediaKind;
  rankings: Ranking[];
  statusCounts: StatusCount[];
  activity: { at: number; count: number }[];
  favourites: number | null;
}) {
  const { c, s } = useUI();
  const total = statusCounts.reduce((sum, item) => sum + item.count, 0);
  const peak = Math.max(0, ...activity.map((day) => day.count));
  if (!rankings.length && !total && !activity.length) return null;
  const day = (at: number) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return <View style={{ gap: 16 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>Stats</Text>
    {rankings.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {rankings.map((ranking) => <View key={ranking.label} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, backgroundColor: c.surface }}>
        <Icon name={ranking.type === "RATED" ? "star" : "heart"} size={13} color={ranking.type === "RATED" ? "#F7BF63" : "#E85D75"} />
        <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{ranking.label}</Text>
      </View>)}
      {favourites != null && favourites > 0 && <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, backgroundColor: c.surface }}>
        <Icon name="heart-outline" size={13} color={c.muted} />
        <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{favourites.toLocaleString()} favourites</Text>
      </View>}
    </View>}
    {total > 0 && <View style={{ gap: 10 }}>
      <Text style={[s.small, { color: c.muted, fontWeight: "700" }]}>Status Distribution</Text>
      <View accessibilityRole="image" accessibilityLabel={statusCounts.map((item) => `${statusLabel(item.status, kind)} ${item.count.toLocaleString()}`).join(", ")}
        style={{ flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden", backgroundColor: c.surface }}>
        {statusCounts.map((item) => <View key={item.status} style={{ flex: item.count, backgroundColor: STATUS_COLORS[item.status] }} />)}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 8 }}>
        {statusCounts.map((item) => <View key={item.status} style={{ width: "33.33%", gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: STATUS_COLORS[item.status] }} />
            <Text style={[s.small, { color: c.text, fontWeight: "700", fontSize: 12 }]}>{statusLabel(item.status, kind)}</Text>
          </View>
          <Text style={[s.small, { fontSize: 12, fontVariant: ["tabular-nums"] }]}>{item.count.toLocaleString()}</Text>
        </View>)}
      </View>
    </View>}
    {activity.length > 1 && peak > 0 && <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
        <Text style={[s.small, { color: c.muted, fontWeight: "700" }]}>Recent Activity Per Day</Text>
        <Text style={[s.small, { fontSize: 11 }]}>Peak {peak.toLocaleString()}</Text>
      </View>
      <View accessibilityRole="image" accessibilityLabel={`Activity per day from ${day(activity[0].at)} to ${day(activity.at(-1)!.at)}, between ${Math.min(...activity.map((item) => item.count))} and ${peak} a day`}
        style={{ height: 72, flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
        {activity.map((item) => <View key={item.at} style={{ flex: 1, height: `${Math.max(4, (item.count / peak) * 100)}%`, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: c.accent, opacity: 0.85 }} />)}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={[s.small, { fontSize: 11 }]}>{day(activity[0].at)}</Text>
        <Text style={[s.small, { fontSize: 11 }]}>{day(activity.at(-1)!.at)}</Text>
      </View>
    </View>}
  </View>;
}

export function TitleStatsSkeleton({ active }: { active: boolean }) {
  const { c } = useUI();
  return <LoadingGroup label="Loading stats" active={active} style={{ gap: 14 }}>
    <SkeletonBlock style={{ width: 70, height: 18, borderRadius: 5 }} />
    <View style={{ flexDirection: "row", gap: 8 }}>
      <SkeletonBlock style={{ width: 170, height: 32, borderRadius: 10, backgroundColor: c.surface }} />
      <SkeletonBlock style={{ width: 150, height: 32, borderRadius: 10, backgroundColor: c.surface }} />
    </View>
    <SkeletonBlock style={{ height: 10, borderRadius: 5 }} />
    <SkeletonBlock style={{ height: 72, borderRadius: 6 }} />
  </LoadingGroup>;
}
