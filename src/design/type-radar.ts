import { AXES, type AxisVector } from "../data/besto-type/taxonomy";
import { svgUri } from "./svg-uri";

const sources = new Map<string, string>();
export const RADAR_VIEWBOX = 200;
const CENTRE = 100;
const RADIUS = 78;

/** Where an axis points, as a unit vector: Strategy at 12 o'clock, then clockwise round the twelve axes. */
export function axisDirection(index: number): { x: number; y: number } {
  const angle = (index / AXES.length) * 2 * Math.PI;
  return { x: Math.sin(angle), y: -Math.cos(angle) };
}

/** A point at `value` (0–100) along an axis, in the radar's 200×200 box. */
export function radarPoint(index: number, value: number, radius = RADIUS): { x: number; y: number } {
  const direction = axisDirection(index);
  const reach = (Math.max(0, Math.min(100, value)) / 100) * radius;
  return { x: CENTRE + direction.x * reach, y: CENTRE + direction.y * reach };
}

/**
 * The 12-axis taste radar as an SVG data URL: rings at 25/50/75/100, a spoke per axis, the shape of `axes` filled in
 * `color`, and an optional second shape (`compare`) outlined in `compareColor` for compatibility.
 */
export function typeRadarSource(axes: AxisVector, color: string, grid: string, compare?: { axes: AxisVector; color: string }): string {
  const key = JSON.stringify([AXES.map((axis) => Math.round(axes[axis])), color, grid, compare && AXES.map((axis) => Math.round(compare.axes[axis])), compare?.color]);
  const held = sources.get(key);
  if (held) return held;
  const polygon = (values: AxisVector) => AXES.map((axis, index) => { const point = radarPoint(index, values[axis]); return `${point.x.toFixed(1)},${point.y.toFixed(1)}`; }).join(" ");
  const rings = [25, 50, 75, 100].map((value) => `<polygon points="${AXES.map((_, index) => { const point = radarPoint(index, value); return `${point.x.toFixed(1)},${point.y.toFixed(1)}`; }).join(" ")}" fill="none" stroke="${grid}" stroke-width="${value === 50 ? 1.2 : 0.8}" ${value === 50 ? "" : "stroke-dasharray=\"2 3\""}/>`).join("");
  const spokes = AXES.map((_, index) => { const end = radarPoint(index, 100); return `<line x1="${CENTRE}" y1="${CENTRE}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}" stroke="${grid}" stroke-width="0.8"/>`; }).join("");
  const other = compare ? `<polygon points="${polygon(compare.axes)}" fill="${compare.color}" fill-opacity="0.12" stroke="${compare.color}" stroke-width="2" stroke-dasharray="4 3" stroke-linejoin="round"/>` : "";
  const mine = `<polygon points="${polygon(axes)}" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/>`;
  const dots = AXES.map((axis, index) => { const point = radarPoint(index, axes[axis]); return `<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="2" fill="${color}"/>`; }).join("");
  const source = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${RADAR_VIEWBOX} ${RADAR_VIEWBOX}">${rings}${spokes}${other}${mine}${dots}</svg>`);
  if (sources.size >= 64) sources.delete(sources.keys().next().value!);
  sources.set(key, source);
  return source;
}
