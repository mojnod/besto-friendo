import { useCallback, useMemo, useState } from "react";
import { Animated, Text, View } from "react-native";
import { Image } from "expo-image";
import { GestureDetector } from "react-native-gesture-handler";
import { recapTimeline, type ActivityDay } from "../data/recap-timeline";
import { useUI } from "../design/ui";
import { introWindow, useIntro, useTapPicker } from "./chart-motion";
import { RecapSectionCard } from "./recap-sections";

const HEIGHT = 112;
const label = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * Daily season bars or weekly year bars, with a line connecting activity levels. No extra network read. Logged
 * episodes stack on top of a lighter part for shows known only from their watch dates, spread across those dates.
 */
export function RecapActivityTimeline({ days, estimated = [], start, end, timeZone, weekly, active = true }: { days: readonly ActivityDay[]; estimated?: readonly ActivityDay[]; start: string; end: string; timeZone: string; weekly: boolean; active?: boolean }) {
  const { c, s } = useUI();
  const [now] = useState(() => Date.now());
  const [width, setWidth] = useState(0);
  const rows = useMemo(() => recapTimeline(days, start, end, timeZone, weekly, now, estimated), [days, start, end, timeZone, weekly, now, estimated]);
  const intro = useIntro(active);
  const resolve = useCallback((x: number) => width > 0 && rows.length ? Math.max(0, Math.min(rows.length - 1, Math.floor(x / width * rows.length))) : null, [width, rows.length]);
  const { picked, gesture } = useTapPicker(resolve);
  const chosen = picked == null ? null : rows[picked];
  const total = rows.reduce((sum, row) => sum + row.episodes, 0);
  const activeDays = rows.reduce((sum, row) => sum + row.activeDays, 0);
  const dated = rows.reduce((sum, row) => sum + row.estimated, 0);
  const max = Math.max(1, ...rows.map((row) => row.episodes + row.estimated));
  const line = useMemo(() => {
    if (!width || !rows.length) return null;
    const path = rows.map((row, index) => `${index ? "L" : "M"}${((index + 0.5) / rows.length * width).toFixed(2)},${(HEIGHT - 2 - (row.episodes + row.estimated) / max * (HEIGHT - 8)).toFixed(2)}`).join(" ");
    return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${HEIGHT}"><path d="${path}" fill="none" stroke="${c.accent}" stroke-opacity="0.8" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`)}`;
  }, [rows, width, max, c.accent]);
  const dateRange = chosen ? chosen.start === chosen.end ? label(chosen.start) : `${label(chosen.start)}–${label(chosen.end)}` : "";
  return <RecapSectionCard>
    <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
      <Text accessibilityRole="header" style={{ color: c.text, fontSize: 16, fontWeight: "800" }}>Activity Timeline</Text>
      <Text style={[s.small, { fontSize: 11 }]}>{weekly ? "Weekly episodes" : "Daily episodes"}</Text>
    </View>
    <Text accessibilityLiveRegion="polite" style={[s.small, { color: chosen ? c.text : c.muted, minHeight: 20 }]}>{chosen ? `${dateRange} · ${chosen.episodes} logged${chosen.estimated ? ` · ${chosen.estimated} from watch dates` : chosen.episodes === 1 ? " episode" : " episodes"}`
      : `${total.toLocaleString()} logged episodes${dated ? ` · ${dated.toLocaleString()} from watch dates` : ` · ${activeDays} active ${activeDays === 1 ? "day" : "days"}`}`}</Text>
    <GestureDetector gesture={gesture}>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
        {!!line && <Animated.View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, opacity: intro }}><Image source={{ uri: line }} accessible={false} contentFit="fill" style={{ width: "100%", height: "100%" }} /></Animated.View>}
        <View style={{ flexDirection: "row", height: "100%", alignItems: "flex-end", gap: rows.length > 70 ? 1 : 2 }}>
          {rows.map((row, index) => <View key={row.start} accessible accessibilityLabel={`${label(row.start)}${row.end !== row.start ? ` to ${label(row.end)}` : ""}: ${row.episodes} logged episodes${row.estimated ? `, ${row.estimated} from watch dates` : ""}`} style={{ flex: 1, minWidth: 0, height: "100%", justifyContent: "flex-end", opacity: picked == null || picked === index ? 1 : 0.3 }}>
            <Animated.View style={{ width: "100%", transformOrigin: "center bottom", transform: [{ scaleY: introWindow(intro, rows.length > 1 ? index / (rows.length - 1) : 0, 0.5) }] }}>
              {row.episodes + row.estimated === 0 ? <View style={{ height: 2, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: c.border, opacity: 0.35 }} /> : <>
                {row.episodes > 0 && <View style={{ height: row.episodes / max * (HEIGHT - 8), borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: (c.accentFill ?? c.accent), opacity: 0.7 }} />}
                {row.estimated > 0 && <View style={{ height: row.estimated / max * (HEIGHT - 8), borderTopLeftRadius: row.episodes ? 0 : 2, borderTopRightRadius: row.episodes ? 0 : 2, backgroundColor: (c.accentFill ?? c.accent), opacity: 0.28 }} />}
              </>}
            </Animated.View>
          </View>)}
        </View>
      </View>
    </GestureDetector>
    {!!rows.length && <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={[s.small, { fontSize: 11 }]}>{label(rows[0].start)}</Text><Text style={[s.small, { fontSize: 11 }]}>{label(rows[rows.length - 1].end)}</Text></View>}
    <Text style={[s.small, { fontSize: 11 }]}>{dated ? "Lighter bars are shows you added watch dates for, spread across those dates. Tap to inspect a day or week." : "Tap the timeline to inspect a day or week."}</Text>
  </RecapSectionCard>;
}
