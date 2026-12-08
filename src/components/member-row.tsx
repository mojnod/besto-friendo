import { memo, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { Icon, useUI } from "../design/ui";
import { isBlocked, useBlockedUsers } from "../data/blocks";
import { rememberProfilePreview } from "../data/profile-preview";
import { UserAvatar } from "./user-avatar";

export type MemberRowPerson = { userId: string; username: string; avatarUrl: string | null; reason?: string };

/**
 * An AniList member in any list (search, followers): avatar and name, opening their profile (`onOpen` runs first,
 * for lists in a modal). An `action` such as Follow takes the chevron's place. Hidden members are left out.
 */
export const MemberRow = memo(function MemberRow({ person, action, onOpen }: { person: MemberRowPerson; action?: ReactNode; onOpen?: () => void }) {
  const { c, s } = useUI();
  useBlockedUsers();
  if (isBlocked(person.userId)) return null;
  const open = () => {
    onOpen?.();
    rememberProfilePreview(person.userId, { username: person.username, avatarUrl: person.avatarUrl });
    router.push({ pathname: "/profile/[id]", params: { id: person.userId } });
  };
  return <View style={{ minHeight: 64, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12 }}>
    <Pressable accessibilityRole="link" accessibilityLabel={`Open ${person.username}'s profile`} onPress={open}
      style={({ pressed }) => ({ flex: 1, minWidth: 0, alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.7 : 1 })}>
      <UserAvatar userId={person.userId} url={person.avatarUrl} name={person.username} size={44} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={1} style={s.cardTitle}>{person.username}</Text>
        {!!person.reason && <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{person.reason}</Text>}
      </View>
      {action == null && <Icon name="chevron-forward" size={18} color={c.muted} />}
    </Pressable>
    {action}
  </View>;
});
