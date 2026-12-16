import { useStrings } from "../data/languages";
import { Keyboard, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { dragLockHandlers } from "../design/drag-lock";
import { Icon, useUI } from "../design/ui";
import { FilterButton, FilterMenu } from "./app-ui";

const sorts = ["Recent", "Rating", "Title"] as const;
type Sort = typeof sorts[number];

/** Both libraries keep their own preferences and share the same inline controls. */
export function LibraryControls({ query, onQuery, placeholder, open, onToggle, statuses, status, onStatus, sort, onSort, displayStatus, series, onSeries }: {
  query: string; onQuery: (value: string) => void; placeholder: string;
  open: boolean; onToggle: () => void;
  statuses: readonly string[]; status: string; onStatus: (value: string) => void;
  displayStatus?: (value: string) => string;
  sort: Sort; onSort: (value: Sort) => void;
  /** Group a show's seasons into one series poster (Library only). */
  series?: boolean; onSeries?: (value: boolean) => void;
}) {
  const t = useStrings();
  const { c } = useUI();
  const active = status !== statuses[0] || sort !== "Recent";
  return <>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 14, paddingRight: 4, height: 36, borderRadius: 18, backgroundColor: c.surface }}>
        <Icon name="search-outline" color={c.muted} size={17} />
        <TextInput accessibilityLabel={t(placeholder)} placeholder={t(placeholder)} placeholderTextColor={c.muted} value={query} onChangeText={onQuery}
          autoCorrect={false} autoCapitalize="none" returnKeyType="search" selectionColor={c.accent} underlineColorAndroid="transparent"
          hitSlop={{ top: 6, bottom: 6 }} style={{ flex: 1, height: 36, paddingVertical: 0, color: c.text, fontSize: 14 }} />
        {!!query && <Pressable accessibilityRole="button" accessibilityLabel={t("Clear search")} hitSlop={8} onPress={() => onQuery("")}
          style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}><Icon name="close-circle" color={c.muted} size={19} /></Pressable>}
      </View>
      <FilterButton open={open} active={active} accessibilityLabel={t("Library Filters")} onPress={() => { Keyboard.dismiss(); onToggle(); }} />
    </View>
    {open && <ScrollView horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ alignItems: "center", gap: 8, paddingRight: 8 }}>
      <FilterMenu label="Status" values={statuses} value={status} onChange={onStatus} display={displayStatus} preferPopover />
      <FilterMenu label="Sort" values={sorts} value={sort} onChange={(value) => onSort(value as Sort)} />
      {onSeries && <Pressable accessibilityRole="switch" accessibilityState={{ checked: Boolean(series) }} accessibilityLabel={t("Group seasons into series")} onPress={() => onSeries(!series)}
        style={({ pressed }) => ({ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: 18, backgroundColor: series ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}>
        <Icon name={series ? "albums" : "albums-outline"} size={15} color={series ? c.accent : c.muted} />
        <Text style={{ color: series ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>{t("Series")}</Text>
      </Pressable>}
      {active && <Pressable accessibilityRole="button" accessibilityLabel={t("Reset library filters")} onPress={() => { onStatus(statuses[0]); onSort("Recent"); }}
        style={{ minHeight: 36, paddingHorizontal: 8, justifyContent: "center" }}>
        <Text style={{ color: c.accent, fontSize: 13, fontWeight: "700" }}>{t("Reset")}</Text>
      </Pressable>}
    </ScrollView>}
  </>;
}
