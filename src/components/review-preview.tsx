import { Text, type StyleProp, type TextStyle } from "react-native";

/** Used inside a link to the full review. Native truncation keeps short reviews intact. */
export function ReviewPreview({ content, lines = 4, style }: {
  content: string; lines?: number; style: StyleProp<TextStyle>;
}) {
  return <Text numberOfLines={lines} ellipsizeMode="tail" style={style}>{content}</Text>;
}
