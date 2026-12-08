import { useState } from "react";
import { Keyboard, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { SheetModal } from "./sheet-modal";

function calendarDate(year: number, month: number, day: number) {
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(year, month, day);
  return date;
}

// Construct local dates explicitly: parsing YYYY-MM-DD as UTC can shift the calendar day.
function localDate(value: string) {
  if (!value) return new Date();
  const [year, month, day] = value.split("-").map(Number);
  return calendarDate(year, month - 1, day);
}
function dateValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** `compact` fits a row beside a label: "Started" and "Finished" with no calendar icon. */
export function WatchDates({ startDate, endDate, onStartChange, onEndChange, error, disabled, compact = false }: {
  startDate: string; endDate: string; onStartChange: (value: string) => void;
  onEndChange: (value: string) => void; error: string | null; disabled?: boolean; compact?: boolean;
}) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [field, setField] = useState<"start" | "end" | null>(null);
  // Kept after closing, so the title does not lose its word while the sheet slides away.
  const [titleField, setTitleField] = useState<"start" | "end">("start");
  const [month, setMonth] = useState(() => new Date());
  const value = field === "start" ? startDate : endDate;
  const close = () => setField(null);
  const choose = (next: string) => {
    if (field === "start") onStartChange(next);
    else if (field === "end") onEndChange(next);
    close();
  };
  const move = (months: number) => {
    const next = calendarDate(month.getFullYear(), month.getMonth() + months, 1);
    if (next.getFullYear() >= 1 && next.getFullYear() <= 9999) setMonth(next);
  };
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const offset = calendarDate(year, monthIndex, 1).getDay();
  const days = calendarDate(year, monthIndex + 1, 0).getDate();
  // Always six weeks, so the sheet keeps its height from month to month.
  const cells = Array.from({ length: 42 }, (_, i) => i >= offset && i < offset + days ? i - offset + 1 : null);
  return <View style={{ gap: 5 }}>
    <View style={{ flexDirection: "row", gap: 8 }}>
      {(["start", "end"] as const).map((key) => {
        const saved = key === "start" ? startDate : endDate;
        return <Pressable key={key} accessibilityRole="button" accessibilityLabel={`Watch ${key} date: ${saved || "not set"}`} accessibilityHint="Opens a calendar to choose or clear this date" accessibilityState={{ disabled, expanded: field === key }} disabled={disabled} onPress={() => { Keyboard.dismiss(); setMonth(localDate(saved)); setTitleField(key); setField(key); }} style={({ pressed }) => ({ flex: 1, minHeight: compact ? 44 : 48, paddingVertical: compact ? 6 : 8, paddingHorizontal: compact ? 10 : 12, borderRadius: 12, backgroundColor: c.surface, flexDirection: "row", alignItems: "center", gap: 8, opacity: disabled || pressed ? 0.6 : 1 })}>
          <View style={{ flex: 1 }}><Text style={[s.meta, compact && { fontSize: 10 }]}>{compact ? (key === "start" ? "STARTED" : "FINISHED") : key === "start" ? "START" : "END"}</Text><Text numberOfLines={1} style={[s.small, { color: saved ? c.text : c.muted }]}>{saved ? localDate(saved).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Add date"}</Text></View>
          {!compact && <Icon name="calendar-outline" size={18} color={c.muted} />}
        </Pressable>;
      })}
    </View>
    {error ? <Text accessibilityRole="alert" style={{ color: c.error, lineHeight: 20 }}>{error}</Text> : null}
    <SheetModal visible={field !== null} onClose={close} closeLabel="Cancel date selection" grabber>
      <ScrollView style={{ maxHeight: height * 0.85, backgroundColor: c.background, borderTopLeftRadius: 20, borderTopRightRadius: 20 }} contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 22, paddingBottom: Math.max(insets.bottom, 12) }}>
        <View style={{ paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={s.sectionTitle}>Watch {titleField} date</Text><Pressable accessibilityRole="button" accessibilityLabel="Cancel date selection" onPress={close} style={{ minHeight: 48, minWidth: 48, justifyContent: "center", alignItems: "center" }}><Icon name="close-outline" color={c.muted} size={24} /></Pressable></View>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous year" onPress={() => move(-12)} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.accent, fontSize: 22 }}>«</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => move(-1)} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Icon name="chevron-back" size={20} color={c.accent} /></Pressable>
          <Text accessibilityLiveRegion="polite" style={[s.body, { flex: 1, textAlign: "center" }]}>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => move(1)} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Icon name="chevron-forward" size={20} color={c.accent} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next year" onPress={() => move(12)} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.accent, fontSize: 22 }}>»</Text></Pressable>
        </View>
        {/* One row per week with seven equal cells: seven widths of 100/7% could round past the row's width on some
            screens and push every Saturday onto the next line, leaving that column empty. */}
        <View style={{ flexDirection: "row" }}>{Array.from({ length: 7 }, (_, i) => <Text key={i} style={[s.small, { flex: 1, textAlign: "center", paddingVertical: 8 }]}>{new Date(2026, 0, 4 + i).toLocaleDateString(undefined, { weekday: "short" })}</Text>)}</View>
        {Array.from({ length: 6 }, (_, week) => <View key={week} style={{ flexDirection: "row" }}>{cells.slice(week * 7, week * 7 + 7).map((day, i) => {
          if (!day) return <View key={i} style={{ flex: 1, height: 48 }} />;
          const date = calendarDate(year, monthIndex, day);
          const selected = dateValue(date) === value;
          return <Pressable key={i} accessibilityRole="button" accessibilityLabel={date.toLocaleDateString(undefined, { dateStyle: "full" })} accessibilityState={{ selected }} onPress={() => choose(dateValue(date))} style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: selected ? (c.accentFill ?? c.accent) : pressed ? c.surface : "transparent" })}><Text style={[s.body, { color: selected ? c.accentText : c.text }]}>{day}</Text></Pressable>;
        })}</View>)}
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 8 }}>{["Today", "Clear date"].map((label) => <Pressable key={label} accessibilityRole="button" onPress={() => choose(label === "Today" ? dateValue(new Date()) : "")} style={({ pressed }) => ({ flex: 1, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}><Text style={{ color: c.accent }}>{label}</Text></Pressable>)}</View>
      </ScrollView>
    </SheetModal>
  </View>;
}
