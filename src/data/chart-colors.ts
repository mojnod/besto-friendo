/** Colours for charts that compare two spreads. Hex only: every palette's tokens are #RRGGBB. */

/** What the overlap used to be, and what a colour we cannot read falls back to. */
export const FALLBACK_OVERLAP_COLOR = "#4CC38A";

type Rgb = [number, number, number];

function parseHex(color: string): Rgb | null {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function toHsl([r, g, b]: Rgb): { h: number; s: number; l: number } {
  const red = r / 255, green = g / 255, blue = b / 255;
  const max = Math.max(red, green, blue), min = Math.min(red, green, blue);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === red ? ((green - blue) / d) % 6 : max === green ? (blue - red) / d + 2 : (red - green) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/**
 * The colour you would get mixing two paints: the hue halfway round the short way between them, the other two
 * channels averaged, a touch softer so it does not out-shout either parent. Yellow and blue meet at green, which is
 * the point: a plain average of their channels lands on a muddy grey, and a fixed mint is not recognisably either.
 */
export function blendColors(a: string, b: string): string | null {
  const first = parseHex(a), second = parseHex(b);
  if (!first || !second) return null;
  const one = toHsl(first), two = toHsl(second);
  // A grey has no hue of its own: borrow the other's rather than dragging the result toward red.
  const hueA = one.s < 0.05 ? two.h : one.h;
  const hueB = two.s < 0.05 ? one.h : two.h;
  const gap = ((hueB - hueA + 540) % 360) - 180;
  const hue = (hueA + gap / 2 + 360) % 360;
  return toHex(fromHsl(hue, Math.min(1, ((one.s + two.s) / 2) * 0.85), Math.max(0, Math.min(1, (one.l + two.l) / 2 - 0.04))));
}

/** Where your colour and theirs overlap: a blend of the two, so the shared part of a chart reads as both. */
export function overlapColor(mine: string, theirs: string): string {
  return blendColors(mine, theirs) ?? FALLBACK_OVERLAP_COLOR;
}

/** `color` at `alpha` (0 to 1) as #RRGGBBAA, or unchanged when it is not a plain hex colour. */
export function withAlpha(color: string, alpha: number): string {
  if (!parseHex(color)) return color;
  const part = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, "0").toUpperCase();
  return `${color.trim()}${part}`;
}

/**
 * Eight categorical hues, one per bar where each bar is its own thing (the Genre Mix), in this fixed order. Each mode
 * has its own steps of the same hues, checked for colour-blind separation against a light card and the darkest dark
 * card. Never more than eight: a ninth would repeat a hue, so such charts show their top eight.
 */
export const SERIES_COLORS = {
  light: ["#2A78D6", "#EB6834", "#1BAF7A", "#EDA100", "#E87BA4", "#008300", "#6250D6", "#E34948"],
  dark: ["#3987E5", "#D95926", "#199E70", "#C98500", "#D55181", "#0CA30C", "#9085E9", "#E66767"],
} as const;
