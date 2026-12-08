// Which shows are airing is the database's answer (anime_mal.phase, see anime-phase.ts), read by
// the query itself. This file only orders them and words the upcoming ones.

export type AiringCandidate = { nextAt: string | null; members?: number | null };

/** Shows with a dated next episode first, soonest at the top; the rest by popularity. */
export function sortAiringOptions<T extends AiringCandidate>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.nextAt && b.nextAt) return Date.parse(a.nextAt) - Date.parse(b.nextAt);
    if (a.nextAt) return -1;
    if (b.nextAt) return 1;
    return (b.members ?? 0) - (a.members ?? 0);
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SOON_DAYS = 45;

/**
 * When an upcoming show starts, in words. The exact day only within the next few weeks: further out,
 * MyAnimeList often stores the first of the month for "sometime that month", so a day would claim more
 * than is known. A show whose start has passed but is still listed as not yet aired says so.
 */
export function upcomingLabel(startDate: string | null | undefined, season: string | null | undefined, year: number | null | undefined, now = Date.now()): string {
  const match = startDate ? /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate) : null;
  if (match) {
    const [, y, m, d] = match;
    const start = Date.UTC(Number(y), Number(m) - 1, Number(d));
    const month = MONTHS[Number(m) - 1];
    const days = (start - now) / 86_400_000;
    if (days < -1) return `Premiered ${month} ${Number(d)}`;
    if (days <= SOON_DAYS) return `Premieres ${month} ${Number(d)}`;
    return `${month} ${y}`;
  }
  if (season && year) return `${season.charAt(0).toUpperCase()}${season.slice(1).toLowerCase()} ${year}`;
  return "Date TBA";
}
