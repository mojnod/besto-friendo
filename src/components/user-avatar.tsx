import { type ImageStyle, type StyleProp } from "react-native";
import { useUI } from "../design/ui";
import { MemberAvatar } from "./member-avatar";
export { AvatarInitial } from "./avatar-initial";

/** A member's round avatar in a list: their AniList avatar, else their initial. */
export function UserAvatar({ url, userId, size, name, label, style }: { url: string | null | undefined; userId?: string | null; size: number; name: string | null | undefined; label?: string; style?: StyleProp<ImageStyle> }) {
  const { c } = useUI();
  return <MemberAvatar userId={userId} source={url ? { uri: url } : null} name={name} size={size} label={label ?? `${name || "Member"} profile picture`} gapColor={c.background} backgroundColor={c.surface} style={style} />;
}
