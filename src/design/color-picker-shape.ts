/** HSV is only the visual picker's coordinate system; palette suggestions use OKLCH. */
export function toHSV(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const h = delta === 0 ? 0 : max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : delta / max, v: max };
}
export function fromHSV(hue: number, saturation: number, value: number): string {
  const h = ((hue % 360) + 360) % 360 / 60, c = value * saturation;
  const x = c * (1 - Math.abs(h % 2 - 1)), m = value - c;
  const channels = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return "#" + channels.map((n) => Math.round(Math.max(0, Math.min(1, n + m)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
