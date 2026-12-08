import { svgUri } from "./svg-uri";

/** The arc starts filling this long before an episode airs, like a clock face. */
export const COUNTDOWN_ARC_MS = 12 * 60 * 60 * 1000;

/** 0 until 12 hours out, then rising to 1 at airtime. No time yet (or no clock yet) is 0. */
export function countdownProgress(nextAt: string | null, now: number): number {
  if (!nextAt || !now) return 0;
  const at = Date.parse(nextAt);
  if (!Number.isFinite(at)) return 0;
  return Math.min(1, Math.max(0, 1 - (at - now) / COUNTDOWN_ARC_MS));
}

const arcSources = new Map<string, string>();

/**
 * A ring drawn on a 74px circle: the track in `track`, and from 12 o'clock clockwise an arc in
 * `color` covering `progress` of the way round (whole ring at 1).
 */
export function countdownArcSource(progress: number, color: string, track: string): string {
  // Minute-sized steps: the row's clock ticks once a minute, so finer arcs are never seen.
  const step = Math.round(Math.min(1, Math.max(0, progress)) * 720) / 720;
  const key = `${step}:${color}:${track}`;
  const cached = arcSources.get(key);
  if (cached) return cached;
  const r = 36, c = 37;
  const angle = step * 2 * Math.PI;
  const x = (c + r * Math.sin(angle)).toFixed(3), y = (c - r * Math.cos(angle)).toFixed(3);
  const arc = step >= 1 ? `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${color}" stroke-width="2"/>`
    : step > 0 ? `<path d="M ${c} ${c - r} A ${r} ${r} 0 ${step > 0.5 ? 1 : 0} 1 ${x} ${y}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`
    : "";
  const source = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 74 74"><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${track}" stroke-width="2"/>${arc}</svg>`);
  if (arcSources.size >= 256) arcSources.delete(arcSources.keys().next().value!);
  arcSources.set(key, source);
  return source;
}
