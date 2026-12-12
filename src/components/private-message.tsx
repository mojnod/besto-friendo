import { useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { sendMessage } from "../data/anilist/activity";
import { useNoticeActions } from "../data/app-data";
import { Icon, useUI } from "../design/ui";
import { PostComposer } from "./post-composer";
import { SheetModal } from "./sheet-modal";

/** A separate composer keeps private drafts out of the public profile form. */
export function PrivateMessageButton({ recipientId, name }: { recipientId: string; name: string }) {
  const { c, s } = useUI();
  const { showNotice } = useNoticeActions();
  const { bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const close = () => { if (!sending) setOpen(false); };

  async function send(text: string) {
    setSending(true);
    try {
      const message = await sendMessage(recipientId, text, true);
      setOpen(false);
      showNotice(message.private && message.recipient.id === recipientId
        ? `Private message sent to ${name}`
        : "AniList did not confirm private delivery. Check your activity before resending.");
    } finally {
      setSending(false);
    }
  }

  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`Send a private message to ${name}`} onPress={() => setOpen(true)}
      style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
      <Icon name="mail-outline" size={20} />
    </Pressable>
    <SheetModal visible={open} onClose={close} closeLabel="Close private message" grabber>
      <View style={{ backgroundColor: c.background, maxHeight: height * 0.85, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 20 }}>
        <View style={{ paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="lock-closed-outline" size={18} color={c.accent} />
          <Text accessibilityRole="header" numberOfLines={2} style={[s.cardTitle, { flex: 1 }]}>Private message to {name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel private message" disabled={sending} onPress={close}
            style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
            <Icon name="close" size={20} color={c.muted} />
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: bottom + 16 }}>
          {open && <PostComposer autoFocus placeholder={`Write privately to ${name}`} submitLabel="Send privately" onSubmit={send} />}
        </ScrollView>
      </View>
    </SheetModal>
  </>;
}
