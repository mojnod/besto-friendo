import { router } from "expo-router";
import { Pressable } from "react-native";
import { useStrings } from "../data/languages";
import { Icon, useUI } from "../design/ui";

export function openConversation(peer: string, anchor?: string) {
  router.push({ pathname: "/messages", params: { peer, ...(anchor && { anchor }) } });
}

export function PrivateMessageButton({ recipientId, name }: { recipientId: string; name: string }) {
  const { c } = useUI();
  const t = useStrings();
  return <Pressable accessibilityRole="button" accessibilityLabel={t("Private messages") + " · " + name}
    onPress={() => openConversation(recipientId)}
    style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
    <Icon name="mail-outline" size={20} />
  </Pressable>;
}
