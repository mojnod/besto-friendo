import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { quickLogWatchLabel, type QuickLogWatchSession } from "../data/quick-log";
import { Icon, useUI } from "../design/ui";
import { SheetModal } from "./sheet-modal";

/** This selects the date editor only; rating, status and progress remain on the current watch. */
export function WatchSessionSelector({ sessions, currentSequence, selectedId, onSelect, disabled }: {
  sessions: readonly QuickLogWatchSession[]; currentSequence: number; selectedId: string | null;
  onSelect: (id: string | null) => void; disabled?: boolean;
}) {
  const { c, s } = useUI();
  const [open, setOpen] = useState(false);
  const options = [...sessions.filter((watch) => watch.sequence < currentSequence).map((watch) => ({ id: watch.id, sequence: watch.sequence })),
    { id: null, sequence: currentSequence }];
  const label = (sequence: number) => `${quickLogWatchLabel(sequence)}${sequence === currentSequence ? " · Current" : ""}`;
  const selected = options.find((watch) => watch.id === selectedId) ?? options[options.length - 1];
  // With one watch there is nothing to choose, and the dates beside it are that watch's.
  if (options.length === 1) return null;
  return <View style={{ gap: 5 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Choose watch: ${label(selected.sequence)}`}
      accessibilityHint="Choose which watch's start and finish dates to edit" accessibilityState={{ expanded: open, disabled: disabled || options.length === 1 }}
      disabled={disabled || options.length === 1} onPress={() => setOpen(true)}
      style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.surface, flexDirection: "row", alignItems: "center", gap: 8, opacity: disabled || pressed ? 0.6 : 1 })}>
      <Text accessibilityLiveRegion="polite" style={[s.body, { flex: 1 }]}>{label(selected.sequence)}</Text>
      {options.length > 1 && <Icon name="chevron-down" size={18} color={c.muted} />}
    </Pressable>
    {selectedId !== null && <Text style={s.small}>Editing dates for {quickLogWatchLabel(selected.sequence).toLowerCase()}. Status and progress above apply to {quickLogWatchLabel(currentSequence).toLowerCase()}.</Text>}
    <SheetModal visible={open} onClose={() => setOpen(false)} closeLabel="Close watch selector" grabber>
      <ScrollView style={{ maxHeight: 420, backgroundColor: c.background, borderTopLeftRadius: 20, borderTopRightRadius: 20 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 22, paddingBottom: 34 }}>
        <Text style={[s.sectionTitle, { marginBottom: 8 }]}>Choose Watch Dates</Text>
        {options.map((watch) => <Pressable key={watch.id ?? "current"} accessibilityRole="button" accessibilityLabel={label(watch.sequence)}
          accessibilityState={{ selected: selected.id === watch.id, disabled }} disabled={disabled}
          onPress={() => { onSelect(watch.id); setOpen(false); }}
          style={{ minHeight: 50, flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: c.border }}>
          <Text style={[s.body, { flex: 1, color: selected.id === watch.id ? c.accent : c.text }]}>{label(watch.sequence)}</Text>
          {selected.id === watch.id && <Icon name="checkmark" size={19} color={c.accent} />}
        </Pressable>)}
      </ScrollView>
    </SheetModal>
  </View>;
}
