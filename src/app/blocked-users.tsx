import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useUI } from "../design/ui";
import { fetchUserProfile, peekUserProfile } from "../data/anilist/users";
import { getProfilePreview } from "../data/profile-preview";
import { blockedUserIds, unblockUser, useBlockedUsers } from "../data/blocks";
import { UserAvatar } from "../components/user-avatar";
import { ScreenHeader } from "../components/screen-header";

type BlockedPerson = { userId: string; username: string; avatarUrl: string | null };

function known(id: string): BlockedPerson | null {
  const profile = peekUserProfile(id);
  if (profile) return { userId: id, username: profile.name, avatarUrl: profile.avatar };
  const preview = getProfilePreview(id);
  return preview ? { userId: id, username: preview.username, avatarUrl: preview.avatarUrl } : null;
}

/** The members hidden on this phone, each with Show Again. AniList has no block list, so this is the app's own. */
export default function BlockedUsers() {
  const { c, s } = useUI();
  useBlockedUsers();
  const ids = blockedUserIds();
  const key = ids.join(",");
  const [people, setPeople] = useState<Map<string, BlockedPerson>>(() => new Map());
  useEffect(() => {
    if (!key) return;
    let active = true;
    const all = key.split(",");
    setPeople(new Map(all.flatMap((id) => { const person = known(id); return person ? [[id, person] as const] : []; })));
    void (async () => {
      // One at a time, and only the first few dozen: AniList allows 30 requests a minute.
      for (const id of all.filter((item) => !known(item)).slice(0, 20)) {
        const profile = await fetchUserProfile(id).catch(() => null);
        if (!active) return;
        if (profile) setPeople((current) => new Map(current).set(id, { userId: id, username: profile.name, avatarUrl: profile.avatar }));
      }
    })();
    return () => { active = false; };
  }, [key]);

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title="Hidden Members" />
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 20, gap: 4, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      {!ids.length && <Text style={s.body}>You have not hidden anyone. To hide someone's posts on this phone, open their profile and choose Hide from its menu.</Text>}
      {ids.map((id) => {
        const person = people.get(id);
        return <View key={id} style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: c.border }}>
          <UserAvatar userId={id} url={person?.avatarUrl ?? null} size={40} name={person?.username ?? "?"} />
          <Text numberOfLines={1} style={[s.cardTitle, { flex: 1 }]}>{person?.username ?? "AniList member"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Show ${person?.username ?? "member"} again`} onPress={() => void unblockUser(id)} style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 16, borderRadius: 19, justifyContent: "center", backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}><Text style={s.link}>Show Again</Text></Pressable>
        </View>;
      })}
    </ScrollView>
  </SafeAreaView>;
}
