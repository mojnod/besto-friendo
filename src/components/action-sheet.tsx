import { SheetPressable } from "./sheet-pressable";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI, type IconName } from "../design/ui";
import { SheetModal } from "./sheet-modal";
import { SHEET_EXIT_MS } from "../design/sheet-motion";

export type ActionSheetItem = { label: string; icon: IconName; destructive?: boolean; onPress: () => void };


/**
 * A short list of actions in the app's own bottom sheet, for "more" menus. Choosing one closes the
 * sheet first and runs the action a moment later, so an action that opens another sheet or dialog
 * does not fight the closing animation.
 */
export function ActionSheet({ visible, title, items, onClose }: { visible: boolean; title?: string; items: readonly ActionSheetItem[]; onClose: () => void }) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  return <SheetModal visible={visible} onClose={onClose} closeLabel="Close menu" estimatedPanelHeight={items.length * 52 + insets.bottom + (title ? 66 : 42)}>
    <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 12, paddingTop: 10, paddingBottom: insets.bottom + 16 }}>
      <View style={{ alignSelf: "center", width: 36, height: 4, borderRadius: 2, backgroundColor: c.border, marginBottom: 8 }} />
      {!!title && <Text numberOfLines={1} style={[s.small, { paddingHorizontal: 12, paddingBottom: 4 }]}>{title}</Text>}
      {items.map((item) => <SheetPressable key={item.label} accessibilityRole="button" onPress={() => { onClose(); setTimeout(item.onPress, SHEET_EXIT_MS + 16); }} style={({ pressed }) => ({ minHeight: 52, paddingHorizontal: 12, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: pressed ? c.border : "transparent" })}>
        <Icon name={item.icon} size={21} color={item.destructive ? c.error : c.text} />
        <Text style={[s.cardTitle, { flex: 1, fontSize: 15, color: item.destructive ? c.error : c.text }]}>{item.label}</Text>
      </SheetPressable>)}
    </View>
  </SheetModal>;
}
