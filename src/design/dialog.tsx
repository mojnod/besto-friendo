import { useSyncExternalStore } from "react";
import { Modal, Pressable, Text, View, useWindowDimensions } from "react-native";
import { useUI } from "./ui";

/**
 * The app's own alert dialog, in place of the phone's native one. `showDialog` takes the same
 * arguments as `Alert.alert` (a title, a message, buttons with a style of default, cancel or
 * destructive); `DialogHost`, mounted once at the root, draws it in the app's colours.
 */
export type DialogButton = { text: string; style?: "default" | "cancel" | "destructive"; onPress?: () => void };
type DialogState = { title: string; message?: string; buttons: DialogButton[] } | null;

let current: DialogState = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function showDialog(title: string, message?: string, buttons: DialogButton[] = [{ text: "OK" }]) {
  current = { title, message, buttons: buttons.length ? buttons : [{ text: "OK" }] };
  emit();
}

function closeDialog() {
  current = null;
  emit();
}


export function DialogHost() {
  const { c, s } = useUI();
  const { width } = useWindowDimensions();
  const dialog = useSyncExternalStore(subscribe, () => current, () => null);
  if (!dialog) return null;
  const sideBySide = dialog.buttons.length === 2;
  const press = (button: DialogButton) => { closeDialog(); button.onPress?.(); };
  return <Modal visible transparent statusBarTranslucent animationType="fade" onRequestClose={closeDialog}>
    <Pressable accessibilityLabel="Close dialog" onPress={closeDialog} style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, backgroundColor: "#000000A8" }}>
      <Pressable accessible={false} style={{ width: Math.min(360, width - 48), borderRadius: 20, backgroundColor: c.surface, padding: 22, gap: 8 }}>
        <Text accessibilityRole="header" style={[s.sectionTitle, { fontSize: 19, lineHeight: 25 }]}>{dialog.title}</Text>
        {!!dialog.message && <Text style={[s.body, { color: c.muted, fontSize: 15, lineHeight: 21 }]}>{dialog.message}</Text>}
        <View style={{ flexDirection: sideBySide ? "row" : "column", gap: 10, marginTop: 14 }}>
          {dialog.buttons.map((button, index) => {
            const quiet = button.style === "cancel";
            const destructive = button.style === "destructive";
            return <Pressable key={`${button.text}-${index}`} accessibilityRole="button" onPress={() => press(button)} style={({ pressed }) => ({ flex: sideBySide ? 1 : undefined, minHeight: 46, borderRadius: 23, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", backgroundColor: quiet ? "transparent" : destructive ? c.error : (c.accentFill ?? c.accent), borderWidth: quiet ? 1 : 0, borderColor: c.border, opacity: pressed ? 0.8 : 1 })}>
              <Text numberOfLines={1} style={{ color: quiet ? c.text : destructive ? "#FFFFFF" : c.accentText, fontSize: 15, fontWeight: "800" }}>{button.text}</Text>
            </Pressable>;
          })}
        </View>
      </Pressable>
    </Pressable>
  </Modal>;
}
