export type ActivityDay = { date: string; episodes: number };
/** `episodes` were logged; `estimated` come from watch dates, spread across them. */
export type TimelineBin = { start: string; end: string; episodes: number; activeDays: number; estimated: number };
const DAY = 86_400_000;

/** Fill quiet days, stop at today and preserve local dates across daylight-saving changes. */
export function recapTimeline(days: readonly ActivityDay[], start: string, end: string, timeZone: string, weekly: boolean, now = Date.now(), estimated: readonly ActivityDay[] = []): TimelineBin[] {
  const from = Date.parse(start), until = Date.parse(end);
  if (!Number.isFinite(from) || !Number.isFinite(until) || until <= from) return [];
  const format = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
  const first = format.format(new Date(from));
  const last = format.format(new Date(Math.min(until - 1, now)));
  const firstAt = Date.parse(`${first}T00:00:00Z`), lastAt = Date.parse(`${last}T00:00:00Z`);
  if (lastAt < firstAt) return [];
  const counts = new Map<string, number>();
  for (const day of days) if (Number.isFinite(day.episodes) && day.episodes > 0) counts.set(day.date, (counts.get(day.date) ?? 0) + day.episodes);
  const spread = new Map<string, number>();
  for (const day of estimated) if (Number.isFinite(day.episodes) && day.episodes > 0) spread.set(day.date, (spread.get(day.date) ?? 0) + day.episodes);
  const bins: TimelineBin[] = [];
  const step = weekly ? 7 : 1;
  for (let at = firstAt; at <= lastAt; at += DAY) {
    const date = new Date(at).toISOString().slice(0, 10);
    if ((at - firstAt) / DAY % step === 0) bins.push({ start: date, end: date, episodes: 0, activeDays: 0, estimated: 0 });
    const bin = bins[bins.length - 1];
    const count = counts.get(date) ?? 0;
    bin.end = date; bin.episodes += count; bin.activeDays += count > 0 ? 1 : 0; bin.estimated += spread.get(date) ?? 0;
  }
  return bins;
}
