import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import type { RatingTake, Scorecard, FriendTaste, SharedFavorite } from "../data/recap-insights";
import { displayScore } from "../data/score-format";
import { useUI } from "../design/ui";
import { CoverImage } from "./cover-image";
import { RecapSectionCard } from "./recap-sections";
import { UserAvatar } from "./user-avatar";

const openTitle = (id: number) => router.push({ pathname: "/anime/[id]", params: { id: String(id) } });
const openProfile = (userId: string) => router.push({ pathname: "/profile/[id]", params: { id: userId } });

function Poster({ uri, width }: { uri: string | null; width: number }) {
  const { c } = useUI();
  return <View style={{ width, height: Math.round(width / 0.7), borderRadius: 6, overflow: "hidden", backgroundColor: c.background }}>
    {uri && <CoverImage uri={uri} width={width} style={{ width: "100%", height: "100%" }} />}
  </View>;
}

function TakeList({ title, aside, rows }: { title: string; aside: string; rows: RatingTake[] }) {
  const { c, s } = useUI();
  return <RecapSectionCard style={{ borderRadius: 18, padding: 18, gap: 12 }}>
    <View style={{ gap: 2 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>
      <Text style={s.small}>{aside}</Text>
    </View>
    {rows.map((row) => <Pressable key={row.mal_id} accessibilityRole="link" accessibilityLabel={`${row.title}: you rated it ${displayScore(row.score)}, AniList ${row.community.toFixed(1)}`}
      onPress={() => openTitle(row.mal_id)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.7 : 1 })}>
      <Poster uri={row.cover_image} width={40} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14 }]}>{row.title}</Text>
        <Text style={s.small}>You <Text style={{ color: c.accent, fontWeight: "800" }}>{displayScore(row.score)}</Text> · AniList {row.community.toFixed(1)}</Text>
      </View>
      <Text style={{ color: c.text, fontSize: 15, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{row.difference > 0 ? "+" : "−"}{Math.abs(row.difference).toFixed(1)}</Text>
    </Pressable>)}
  </RecapSectionCard>;
}

/** Ratings that part most from everyone else's: hidden gems above, hot takes below. */
export function RatingTakes({ gems, takes }: { gems: RatingTake[]; takes: RatingTake[] }) {
  return <>
    {!!gems.length && <TakeList title="Hidden Gems" aside="You rated these well above AniList's average" rows={gems} />}
    {!!takes.length && <TakeList title="Hot Takes" aside="You rated these well below AniList's average" rows={takes} />}
  </>;
}

/** How much of the period's best anime the member saw, by AniList's scores. */
export function ScorecardCard({ scorecard, period }: { scorecard: Scorecard; period: string }) {
  const { c, s } = useUI();
  const size = scorecard.top.length;
  return <RecapSectionCard style={{ borderRadius: 18, padding: 18, gap: 14 }}>
    <View style={{ gap: 2 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{period} Scorecard</Text>
      <Text style={s.small}>The {size} highest-rated shows that premiered in {period}, by AniList score</Text>
    </View>
    <Text style={{ color: c.text, fontSize: 26, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{scorecard.watched} <Text style={[s.body, { fontWeight: "700" }]}>of {size} watched</Text></Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {scorecard.top.map((title) => <Pressable key={title.mal_id} accessibilityRole="link" accessibilityLabel={`#${title.rank} ${title.title}${title.watched ? ", watched" : ""}`} onPress={() => openTitle(title.mal_id)}
        style={({ pressed }) => ({ width: "18.4%", opacity: pressed ? 0.7 : title.watched ? 1 : 0.35 })}>
        <View style={{ width: "100%", aspectRatio: 0.7, borderRadius: 6, overflow: "hidden", backgroundColor: c.background }}>
          {title.cover_image && <CoverImage uri={title.cover_image} width={64} style={{ width: "100%", height: "100%" }} />}
          <View style={{ position: "absolute", top: 3, left: 3, paddingHorizontal: 4, borderRadius: 4, backgroundColor: "#090A0DCC" }}>
            <Text style={{ color: "#FFFFFF", fontSize: 9, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{title.rank}</Text>
          </View>
        </View>
      </Pressable>)}
    </View>
    {scorecard.favorite && <Text style={s.small}>Your favourite, <Text style={{ color: c.text, fontWeight: "800" }}>{scorecard.favorite.title}</Text> ({displayScore(scorecard.favorite.score)}), is #{scorecard.favorite.rank} on AniList.</Text>}
  </RecapSectionCard>;
}

/** The friend who rated this period most like the member, and favourites they share with friends. */
export function FriendsCard({ closest, sharedFavorites }: { closest: FriendTaste | null; sharedFavorites: SharedFavorite[] }) {
  const { c, s } = useUI();
  const names = (friends: SharedFavorite["friends"]) => friends.length <= 2 ? friends.map((friend) => friend.username).join(" and ")
    : `${friends[0].username}, ${friends[1].username} and ${friends.length - 2} more`;
  return <RecapSectionCard style={{ borderRadius: 18, padding: 18, gap: 14 }}>
    {closest && <Pressable accessibilityRole="link" accessibilityLabel={`Closest taste: ${closest.username}`} onPress={() => openProfile(closest.userId)}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.7 : 1 })}>
      <UserAvatar url={closest.avatarUrl} userId={closest.userId} size={44} name={closest.username} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>Closest taste</Text>
        <Text style={s.cardTitle}>{closest.username}</Text>
        <Text style={s.small}>{closest.shared} shows you both rated, {closest.apart.toFixed(1)} points apart on average</Text>
      </View>
    </Pressable>}
    {!!sharedFavorites.length && <View style={{ gap: 10 }}>
      <Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>Loved together</Text>
      {sharedFavorites.map((row) => <Pressable key={row.mal_id} accessibilityRole="link" accessibilityLabel={`${row.title}: you and ${names(row.friends)} loved it`} onPress={() => openTitle(row.mal_id)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.7 : 1 })}>
        <Poster uri={row.cover_image} width={36} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={[s.cardTitle, { fontSize: 14 }]}>{row.title}</Text>
          <Text numberOfLines={2} style={s.small}>You and {names(row.friends)} rated it {displayScore(8.5)} or higher</Text>
        </View>
        <View style={{ flexDirection: "row" }}>
          {row.friends.slice(0, 3).map((friend, index) => <View key={friend.userId} style={{ marginLeft: index ? -8 : 0 }}><UserAvatar url={friend.avatarUrl} userId={friend.userId} size={24} name={friend.username} /></View>)}
        </View>
      </Pressable>)}
    </View>}
  </RecapSectionCard>;
}

/** A change of Persona across the period, as a headline rather than a footnote. */
export function PersonaShift({ from, to }: { from: string; to: string }) {
  const { c, s } = useUI();
  return <RecapSectionCard accessibilityLabel={`Your taste evolved from ${from} to ${to}`} style={{ borderRadius: 18, padding: 20, gap: 8, borderWidth: 1, borderColor: c.accent }}>
    <Text style={[s.eyebrow, { color: c.accent }]}>YOUR TASTE EVOLVED</Text>
    <Text style={{ color: c.text, fontSize: 22, lineHeight: 28, fontWeight: "900" }}>{from} → {to}</Text>
    <Text style={s.small}>Your Persona at the start of this period, and at the end.</Text>
  </RecapSectionCard>;
}
