import { useStrings } from "../data/languages";
import { useState, type PropsWithChildren } from "react";
import { heavy } from "../design/fonts";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Aurora } from "../design/aurora";
import { Grain } from "../design/grain";
import { Icon, useUI } from "../design/ui";
import { withAlpha } from "../data/chart-colors";
import type { Season } from "../data/taste-insights";
import { WEEKDAYS, type RecapMoment } from "../data/recap-extras";
import { formatScore } from "../data/rating-buckets";
import { FadeImage } from "./fade-image";

const SEASONS: Season[] = ["winter", "spring", "summer", "fall"];
const seasonLabel = (season: Season) => season[0].toUpperCase() + season.slice(1);

/** Plain content cards keep charts and breakdowns easy to read inside recaps. */
export function RecapSectionCard({ children, style, accessibilityLabel }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; accessibilityLabel?: string }>) {
  const { c } = useUI();
  const cardStyle = [{ backgroundColor: c.surface, borderRadius: 16, padding: 16, gap: 12 }, style];
  return <View accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel} style={cardStyle}>{children}</View>;
}

/** Keep the period mode, season, and year controls together on compact screens. */
export function RecapControls({ mode, season, year, onMode, onSeason, onYear, disabled = false }: {
  mode: "season" | "year";
  season: Season;
  year: number;
  onMode: (mode: "season" | "year") => void;
  onSeason: (season: Season) => void;
  onYear: (year: number) => void;
  disabled?: boolean;
}) {
  const { c, s } = useUI();
  const [menuOpen, setMenuOpen] = useState(false);
  const thisYear = new Date().getFullYear();
  return <View style={{ zIndex: 10, opacity: disabled ? 0.5 : 1 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", padding: 2, borderRadius: 14, backgroundColor: c.surface }}>
        {(["season", "year"] as const).map((value) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: mode === value, disabled }} disabled={disabled} onPress={() => { onMode(value); setMenuOpen(false); }} style={({ pressed }) => ({ minHeight: 34, paddingHorizontal: 10, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: mode === value ? c.accentSoft : "transparent", opacity: pressed ? 0.65 : 1 })}>
          <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: mode === value ? c.accent : c.text, fontSize: 12, fontWeight: "800" }}>{value === "season" ? "Season" : "Year"}</Text>
        </Pressable>)}
      </View>
      {mode === "season" && <View style={{ zIndex: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Season: ${seasonLabel(season)}`} accessibilityState={{ expanded: menuOpen, disabled }} disabled={disabled} onPress={() => setMenuOpen((open) => !open)} style={({ pressed }) => ({ minHeight: 34, paddingHorizontal: 9, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.75 : 1 })}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: c.text, fontSize: 12, fontWeight: "800" }}>{seasonLabel(season)}</Text>
          <Icon name={menuOpen ? "chevron-up" : "chevron-down"} size={14} color={c.muted} />
        </Pressable>
        {menuOpen && <View style={{ position: "absolute", top: 40, left: 0, minWidth: 140, padding: 5, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, elevation: 6, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>
          {SEASONS.map((value) => <Pressable key={value} accessibilityRole="menuitem" accessibilityState={{ selected: value === season, disabled }} disabled={disabled} onPress={() => { onSeason(value); setMenuOpen(false); }} style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: value === season ? c.accentSoft : pressed ? c.background : "transparent" })}>
            <Text style={{ color: value === season ? c.accent : c.text, fontSize: 14, fontWeight: value === season ? "800" : "600" }}>{seasonLabel(value)}</Text>
            {value === season && <Icon name="checkmark" size={16} color={c.accent} />}
          </Pressable>)}
        </View>}
      </View>}
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 34, paddingHorizontal: 2, borderRadius: 12, backgroundColor: c.surface }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous year" accessibilityState={{ disabled: disabled || year <= 2021 }} disabled={disabled || year <= 2021} onPress={() => onYear(Math.max(2021, year - 1))} hitSlop={4} style={({ pressed }) => ({ width: 27, height: 34, alignItems: "center", justifyContent: "center", opacity: disabled || year <= 2021 ? 0.3 : pressed ? 0.65 : 1 })}><Icon name="chevron-back" size={16} color={c.muted} /></Pressable>
        <Text style={[s.cardTitle, { minWidth: 38, fontSize: 14, textAlign: "center", fontVariant: ["tabular-nums"] }]}>{year}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next year" accessibilityState={{ disabled: disabled || year >= thisYear }} disabled={disabled || year >= thisYear} onPress={() => onYear(year + 1)} hitSlop={4} style={({ pressed }) => ({ width: 27, height: 34, alignItems: "center", justifyContent: "center", opacity: disabled || year >= thisYear ? 0.3 : pressed ? 0.65 : 1 })}><Icon name="chevron-forward" size={16} color={c.muted} /></Pressable>
      </View>
    </View>
  </View>;
}

export function RecapCardSurface({ children, accent, palette, fadeColor, style, accessibilityLabel, animated = true }: PropsWithChildren<{
  accent: string;
  palette?: string[];
  fadeColor?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  animated?: boolean;
}>) {
  const colors = palette && palette.length >= 2 ? palette : [accent, "#72D3CC", "#B78BE3"];
  return <View accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel} style={[style, { overflow: "hidden" }]}>
    <Aurora colors={colors} animated={animated} strength={animated ? 0.34 : 0.24} />
    {!!fadeColor && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <LinearGradient colors={[withAlpha(fadeColor, 0), withAlpha(fadeColor, 0), withAlpha(fadeColor, 0.72)]} locations={[0, 0.4, 1]} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
    </View>}
    <Grain />
    {children}
  </View>;
}

export function StatGrid({ items }: { items: { value: string | number; label: string; detail?: string }[] }) {
  const { c, s } = useUI();
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
    {items.map((item) => <RecapSectionCard key={item.label} accessibilityLabel={`${item.label}: ${item.value}${item.detail ? `, ${item.detail}` : ""}`} style={{ flexGrow: 1, flexBasis: "46%", minHeight: 84, padding: 14, borderRadius: 16, gap: 3 }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: c.text, fontSize: 26, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{item.value}</Text>
      <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{item.label}</Text>
      {!!item.detail && <Text style={s.small}>{item.detail}</Text>}
    </RecapSectionCard>)}
  </View>;
}

function Card({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  const { s } = useUI();
  return <RecapSectionCard style={{ borderRadius: 18, padding: 18, gap: 14 }}>
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
      <Text style={s.sectionTitle}>{title}</Text>
      {!!aside && <Text style={[s.small, { flexShrink: 1, textAlign: "right" }]}>{aside}</Text>}
    </View>
    {children}
  </RecapSectionCard>;
}

/** Vertical bars with the value above and the label below. Every bar with a value is drawn in full colour; the peak is marked by its value and label. */
function Bars({ rows, height = 110 }: { rows: { label: string; value: number; highlight?: boolean; a11y: string }[]; height?: number }) {
  const { c } = useUI();
  const max = Math.max(1, ...rows.map((row) => row.value));
  return <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6, height: height + 34 }}>
    {rows.map((row) => <View key={row.label} accessible accessibilityLabel={row.a11y} style={{ flex: 1, alignItems: "center", gap: 4 }}>
      <Text style={{ color: row.highlight ? c.accent : c.muted, fontSize: 10, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{row.value || ""}</Text>
      <View style={{ width: "100%", maxWidth: 26, height: Math.max(3, (row.value / max) * height), borderRadius: 6, backgroundColor: row.value ? (c.accentFill ?? c.accent) : c.border }} />
      <Text numberOfLines={1} style={{ color: row.highlight ? c.text : c.muted, fontSize: 10, fontWeight: row.highlight ? "800" : "600" }}>{row.label}</Text>
    </View>)}
  </View>;
}

export function WeekdayChart({ weekdays, favorite }: { weekdays: number[]; favorite: number | null }) {
  const highest = Math.max(0, ...weekdays);
  const busiestDays = highest > 0 ? weekdays.flatMap((value, index) => value === highest ? [WEEKDAYS[index]] : []) : favorite == null ? [] : [WEEKDAYS[favorite]];
  const busiestLabel = busiestDays.length > 1
    ? `${busiestDays.slice(0, -1).map((day) => `${day}s`).join(", ")} and ${busiestDays[busiestDays.length - 1]}s`
    : busiestDays[0] ? `${busiestDays[0]}s` : "";
  return <Card title="Your Week" aside={busiestLabel ? `Most on ${busiestLabel}` : undefined}>
    <Bars rows={weekdays.map((value, index) => ({ label: WEEKDAYS[index].slice(0, 3), value, highlight: highest > 0 && value === highest, a11y: `${WEEKDAYS[index]}: ${value} episodes` }))} />
  </Card>;
}

/** Days in a month key that have passed: "2026-02" has 28, and the current month counts up to today. */
function monthDays(key: string, now: Date) {
  const year = Number(key.slice(0, 4)), month = Number(key.slice(5, 7));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return year === now.getFullYear() && month === now.getMonth() + 1 ? Math.min(days, now.getDate()) : days;
}

/** The busiest month is the one with the most episodes a day, so a short February can beat a long January. */
export function MonthlyBars({ rows, now = new Date() }: { rows: { key: string; label: string; episodes: number }[]; now?: Date }) {
  const rate = (row: typeof rows[number]) => row.episodes / monthDays(row.key, now);
  const peakRate = Math.max(0, ...rows.map((row) => row.episodes > 0 ? rate(row) : 0));
  const peaks = peakRate > 0 ? rows.filter((row) => row.episodes > 0 && Math.abs(rate(row) - peakRate) < 1e-9) : [];
  return <Card title="Episodes by Month" aside={peaks.length ? `Busiest: ${peaks.map((row) => row.label).join(", ")} · ${peakRate.toFixed(1)} a day` : undefined}>
    <Bars rows={rows.map((row) => ({ label: row.label, value: row.episodes, highlight: peakRate > 0 && Math.abs(rate(row) - peakRate) < 1e-9, a11y: `${row.label}: ${row.episodes} episodes` }))} />
  </Card>;
}

/** First finish, last finish, least favorite: one row of covers with what each one was. */
export function MomentRow({ items }: { items: { label: string; moment: RecapMoment }[] }) {
  const { c, s } = useUI();
  if (!items.length) return null;
  return <RecapSectionCard style={{ flexDirection: "row", gap: 10 }}>
    {items.map(({ label, moment }) => <Pressable key={label} accessibilityRole="link" accessibilityLabel={`${label}: ${moment.title}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(moment.id) } })} style={({ pressed }) => ({ flex: 1, gap: 6, opacity: pressed ? 0.75 : 1 })}>
      <Text style={[s.small, { fontWeight: "800", color: c.accent }]}>{label}</Text>
      <FadeImage source={moment.cover ? { uri: moment.cover } : undefined} contentFit="cover" style={{ width: "100%", aspectRatio: 0.7, borderRadius: 10, backgroundColor: c.surface }} />
      <Text numberOfLines={2} style={[s.small, { color: c.text, fontWeight: "700" }]}>{moment.title}</Text>
      <Text style={s.small}>{moment.score != null ? `Rated ${formatScore(moment.score)}` : new Date(moment.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</Text>
    </Pressable>)}
  </RecapSectionCard>;
}

/** A single stacked bar with a legend: formats, or new versus older shows. */
export function SplitBar({ title, aside, rows }: { title: string; aside?: string; rows: { name: string; count: number }[] }) {
  const { c, s } = useUI();
  const palette = [c.accent, "#70A9C6", "#83AB8C", "#D6B568", "#AC91BA", "#CE8B7B", "#858A94"];
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (!total) return null;
  return <Card title={title} aside={aside}>
    <View accessible accessibilityLabel={rows.map((row) => `${row.name}: ${row.count}`).join(", ")} style={{ flexDirection: "row", height: 14, gap: 2, borderRadius: 7, overflow: "hidden" }}>
      {rows.map((row, index) => <View key={row.name} style={{ flex: row.count, backgroundColor: palette[index % palette.length] }} />)}
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {rows.map((row, index) => <View key={row.name} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: palette[index % palette.length] }} />
        <Text style={s.small}>{row.name} <Text style={{ color: c.text, fontWeight: "800" }}>{row.count}</Text> · {Math.round(row.count / total * 100)}%</Text>
      </View>)}
    </View>
  </Card>;
}

/**
 * A chapter of the stats, the same in Analytics and in recaps so both read as one story in one order: Overview,
 * How You Rate, What You Watch, How You Watch. A numbered kicker in the accent, the title, and one
 * line saying what the chapter answers. Overview goes unnumbered.
 */
export function StatsChapter({ number, kicker, title, caption }: { number?: number; kicker: string; title: string; caption?: string }) {
  const { c, s } = useUI();
  return <View style={{ gap: 6, marginTop: 18 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      {number != null && <Text style={{ color: c.accent, fontSize: 12, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{String(number).padStart(2, "0")}</Text>}
      {number != null && <View style={{ width: 18, height: 2, borderRadius: 1, backgroundColor: withAlpha(c.accent, 0.6) }} />}
      <Text style={{ color: c.muted, fontSize: 11, fontWeight: "800", letterSpacing: 1.6 }}>{kicker.toUpperCase()}</Text>
    </View>
    <Text accessibilityRole="header" style={[s.sectionTitle, { fontSize: 22, lineHeight: 28, ...heavy() }]}>{title}</Text>
    {!!caption && <Text style={s.small}>{caption}</Text>}
  </View>;
}

/** The chapter's secondary stats, opened in place. One per chapter, at its foot. */
export function ShowMore({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  const t = useStrings();
  const { c, s } = useUI();
  return <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={open ? `Hide more ${label}` : `Show more ${label}`} onPress={onToggle}
    style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 12, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}>
    <Text style={[s.link, { fontSize: 13 }]}>{t(open ? "Show less" : `More ${label}`)}</Text>
    <Icon name={open ? "chevron-up" : "chevron-down"} size={15} color={c.accent} />
  </Pressable>;
}
