import { dayKey, groupByLocalDay, SCHEDULE_DAYS, type ScheduleDay, type ScheduleEntry } from "./airing-schedule";

export type CalendarDay = ScheduleDay & { weekday: string; date: string; today: boolean };
export type CalendarRow = { key: string; index: number; entries: (ScheduleEntry | null)[] };

/** Keep empty days visible. A rolling 168-hour window can also contain part of an eighth local date. */
export function scheduleCalendarDays(entries: readonly ScheduleEntry[], now: number): CalendarDay[] {
  const today = new Date(now);
  const groups = new Map(groupByLocalDay(entries, now).map((day) => [day.key, day]));
  const dates = new Map<string, Date>();
  for (let index = 0; index < SCHEDULE_DAYS; index++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + index);
    dates.set(dayKey(date), date);
  }
  // Preserve every returned airing, including one on the last, partially covered date.
  for (const entry of entries) {
    const date = new Date(entry.at);
    if (!Number.isNaN(date.getTime())) dates.set(dayKey(date), new Date(date.getFullYear(), date.getMonth(), date.getDate()));
  }
  return [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([key, date]) => ({
    key, label: groups.get(key)?.label ?? date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }),
    items: [...(groups.get(key)?.items ?? [])].sort((a, b) => a.at.localeCompare(b.at) || b.members - a.members || a.id - b.id),
    weekday: date.toLocaleDateString(undefined, { weekday: "short" }),
    date: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    today: key === dayKey(today),
  }));
}

/** One virtualized row spans the days; it never mounts an entire day's poster collection. */
export function scheduleCalendarRows(days: readonly CalendarDay[]): CalendarRow[] {
  const count = Math.max(1, ...days.map((day) => day.items.length));
  return Array.from({ length: count }, (_, index) => {
    const entries = days.map((day) => day.items[index] ?? null);
    return { index, entries, key: entries.map((entry) => entry ? `${entry.id}@${entry.at}` : "empty").join(":") };
  });
}

export function scheduleCalendarMetrics(viewportWidth: number, dayCount: number, fontScale = 1) {
  const gap = 8;
  const edgePadding = 20;
  const calendarWidth = Math.max(0, viewportWidth - edgePadding * 2);
  const count = Math.max(1, dayCount);
  const columnWidth = Math.max(108, Math.min(140, Math.floor((calendarWidth - gap * 2) / 3)));
  const scale = Math.max(1, fontScale);
  const posterHeight = Math.round(columnWidth / 0.7);
  return { gap, edgePadding, calendarWidth, columnWidth, boardWidth: columnWidth * count + gap * (count - 1), posterHeight, rowHeight: posterHeight + gap, headerHeight: Math.ceil(50 * scale) };
}
