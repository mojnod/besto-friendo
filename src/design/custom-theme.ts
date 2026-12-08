import { DEFAULT_PALETTE, LIGHT_BASE, palettes, type Palette, type ThemeColors } from "./palettes";

/** Version 2 adds independent navigation, icon and logo colors to the original semantic roles. */
export const TOKEN_LABELS = {
  accent: "Primary accent", secondaryAccent: "Secondary accent", background: "App background",
  surface: "Card background", elevated: "Elevated surface", text: "Primary text",
  muted: "Muted text", border: "Borders & dividers", navigationSelected: "Selected navigation",
  navigationBackground: "Navigation background", navigationIcon: "Navigation icons", icon: "Icons", logo: "Logo",
} as const;
export type Token = keyof typeof TOKEN_LABELS;
export type ThemeTokens = Record<Token, string>;
export type CustomTheme = { version: 2; id: string; name: string; dark: boolean; tokens: ThemeTokens };
export type ThemeSelection = { kind: "preset"; id: Palette } | { kind: "custom"; id: string };
export type ThemeLibrary = { version: 2; themes: CustomTheme[]; selection: ThemeSelection };
export const EMPTY_LIBRARY: ThemeLibrary = { version: 2, themes: [], selection: { kind: "preset", id: "classic" } };
export const HEX = /^#[\da-f]{6}$/i;
export const THEME_ID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = (n: number) => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
const encoded = (n: number) => n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055;
const hexRGB = (channels: number[]) => "#" + channels.map((n) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => rgb(hex).map(linear).reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function mix(a: string, b: string, amount: number): string {
  const other = rgb(b);
  return hexRGB(rgb(a).map((n, i) => encoded(linear(n) * (1 - amount) + linear(other[i]) * amount)));
}
export function foreground(background: string): string {
  return contrast("#FFFFFF", background) > contrast("#000000", background) ? "#FFFFFF" : "#000000";
}
/** Find the smallest linear-light blend toward black/white satisfying every supplied surface. */
export function readable(color: string, backgrounds: string[], target = 4.5): string {
  if (backgrounds.every((bg) => contrast(color, bg) >= target)) return color;
  let best = color, amount = 2;
  const ends = ["#000000", "#FFFFFF"];
  const fittingEnds = ends.filter((end) => backgrounds.every((bg) => contrast(end, bg) >= target));
  if (!fittingEnds.length) {
    let ranges = [[0, 1]];
    for (const bg of backgrounds) {
      const luminance = (contrast("#000000", bg) - 1) * 0.05;
      const low = (luminance + 0.05) / target - 0.05, high = target * (luminance + 0.05) - 0.05;
      const allowed = [[0, Math.min(1, low)], [Math.max(0, high), 1]].filter(([a, b]) => a <= b);
      ranges = ranges.flatMap(([a, b]) => allowed.map(([c, d]) => [Math.max(a, c), Math.min(b, d)]).filter(([start, end]) => start <= end));
      if (!ranges.length) return color;
    }
  }
  for (const end of fittingEnds.length ? fittingEnds : ends) {
    let low = 0, high = 1;
    // Opposite-brightness surfaces can admit a narrow middle tone even when neither endpoint works.
    if (!backgrounds.every((bg) => contrast(end, bg) >= target)) {
      high = 0;
      for (let step = 1; step < 256; step++) {
        if (backgrounds.every((bg) => contrast(mix(color, end, step / 256), bg) >= target)) { high = step / 256; low = (step - 1) / 256; break; }
      }
      if (!high) continue;
    }
    for (let i = 0; i < 20; i++) {
      const mid = (low + high) / 2;
      if (backgrounds.every((bg) => contrast(mix(color, end, mid), bg) >= target)) high = mid;
      else low = mid;
    }
    if (high < amount) { best = mix(color, end, high); amount = high; }
  }
  return best;
}

// OKLab → OKLCH hue rotation; gamut-map by reducing chroma before conversion to sRGB.
export function coordinated(color: string, degrees: number): string {
  const [r, g, b] = rgb(color).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = Math.atan2(bb, a) + degrees * Math.PI / 180;
  let C = Math.hypot(a, bb);
  for (let i = 0; i < 40; i++, C *= 0.9) {
    const A = C * Math.cos(h), B = C * Math.sin(h);
    const ll = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const mm = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const ss = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const channels = [4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss, -1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss, -0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss];
    if (channels.every((n) => n >= -0.00001 && n <= 1.00001)) return hexRGB(channels.map(encoded));
  }
  return hexRGB([L ** 3, L ** 3, L ** 3].map(encoded));
}

export function tokensFromPreset(id: Palette): ThemeTokens {
  return tokensFromColors(palettes[id].colors);
}
function tokensFromColors(c: ThemeColors): ThemeTokens {
  return { accent: c.accent, secondaryAccent: c.accent, background: c.background, surface: c.surface,
    elevated: c.secondarySurface, text: c.text, muted: c.muted, border: c.border, navigationSelected: c.accent,
    navigationBackground: c.background, navigationIcon: c.text, icon: c.text, logo: c.text };
}
export function generateTokens(primary: string, dark: boolean): ThemeTokens {
  const base = dark ? tokensFromPreset("classic") : tokensFromColors(LIGHT_BASE);
  const surfaces = [base.background, base.surface, base.elevated];
  const accent = readable(primary, surfaces);
  return { ...base, accent, secondaryAccent: readable(coordinated(primary, 45), surfaces),
    navigationSelected: accent, border: readable(base.border, surfaces, 3),
    text: readable(base.text, surfaces), muted: readable(base.muted, surfaces), icon: readable(base.text, surfaces),
    navigationIcon: readable(base.text, [base.navigationBackground]), logo: readable(base.text, [base.background]) };
}
export function resolveCustomTheme(theme: Pick<CustomTheme, "tokens" | "dark">): ThemeColors {
  const t = theme.tokens;
  let amount = 0.07;
  const foregrounds = [t.text, t.muted, t.accent, t.secondaryAccent, t.icon];
  while (amount > 0.0001 && (foregrounds.some((color) => contrast(color, mix(t.surface, t.accent, amount)) < 4.5) || contrast(t.border, mix(t.surface, t.accent, amount)) < 3)) amount /= 2;
  const accentSoft = amount > 0.0001 ? mix(t.surface, t.accent, amount) : t.surface;
  const surfaces = [t.background, t.surface, t.elevated];
  return { ...t, secondarySurface: t.elevated, warmSurface: t.surface, accentSoft,
    hero: t.elevated, heroText: t.text, heroMuted: t.muted, heroAccent: t.secondaryAccent,
    accentText: foreground(t.accent), accentPressed: readable(mix(t.accent, foreground(t.accent), 0.12), [foreground(t.accent)]),
    accentHover: readable(mix(t.accent, foreground(t.accent), 0.06), [foreground(t.accent)]), disabledSurface: mix(t.surface, t.muted, 0.12),
    success: readable("#218546", surfaces), warning: readable("#AA6800", surfaces), error: readable("#D9484E", surfaces),
    artworkAccent: readable(t.accent, ["#090A0D", "#292A2D"]) };
}
export type ContrastIssue = { token: Token; background: string; ratio: number; target: number; suggestion: string | null };
export function contrastIssues(tokens: ThemeTokens, dark = true): ContrastIssue[] {
  const c = resolveCustomTheme({ tokens, dark });
  const surfaces = [tokens.background, tokens.surface, tokens.elevated, c.accentSoft];
  const issues: ContrastIssue[] = [];
  for (const token of ["text", "muted", "accent", "secondaryAccent", "border", "icon", "navigationSelected", "navigationIcon", "logo"] as Token[]) {
    const backgrounds = token === "navigationSelected" || token === "navigationIcon" ? [tokens.navigationBackground] : token === "logo" ? [tokens.background] : surfaces;
    const target = token === "border" ? 3 : 4.5;
    const ratio = Math.min(...backgrounds.map((bg) => contrast(tokens[token], bg)));
    if (ratio < target) {
      const suggestion = readable(tokens[token], backgrounds, target);
      issues.push({ token, background: token === "navigationSelected" || token === "navigationIcon" ? "navigation background" : token === "logo" ? "app background" : "app, card, elevated or selected surfaces", ratio, target,
        suggestion: backgrounds.every((bg) => contrast(suggestion, bg) >= target) ? suggestion : null });
    }
  }
  return issues;
}
export function parseCustomTheme(value: unknown): CustomTheme | null {
  if (!value || typeof value !== "object") return null;
  const t = value as Omit<CustomTheme, "version"> & { version: number };
  if ((t.version !== 1 && t.version !== 2) || typeof t.id !== "string" || !THEME_ID.test(t.id) || typeof t.name !== "string" || !t.name.trim() || Array.from(t.name.trim()).length > 40 || typeof t.dark !== "boolean" || !t.tokens || typeof t.tokens !== "object") return null;
  const tokens = {} as ThemeTokens;
  const legacyDefaults: Partial<ThemeTokens> = { navigationBackground: t.tokens.background, navigationIcon: t.tokens.text, icon: t.tokens.text, logo: t.tokens.text };
  for (const key of Object.keys(TOKEN_LABELS) as Token[]) {
    const color = t.tokens[key] ?? (t.version === 1 ? legacyDefaults[key] : undefined);
    if (typeof color !== "string" || !HEX.test(color)) return null;
    tokens[key] = color.toUpperCase();
  }
  return { version: 2, id: t.id, name: t.name.trim(), dark: t.dark, tokens };
}
/** Reject corrupt or future schemas as a unit, so an older client never overwrites unknown data. */
export function parseLibrary(value: unknown): ThemeLibrary | null {
  if (!value || typeof value !== "object") return null;
  const lib = value as Omit<ThemeLibrary, "version"> & { version: number };
  if ((lib.version !== 1 && lib.version !== 2) || !Array.isArray(lib.themes) || lib.themes.length > 20) return null;
  const themes = lib.themes.map(parseCustomTheme);
  if (themes.some((theme) => !theme) || lib.themes.some((theme) => theme.version !== lib.version) || new Set(themes.map((theme) => theme!.id)).size !== themes.length) return null;
  const selected = lib.selection;
  if (!selected || typeof selected.id !== "string") return null;
  if (selected.kind === "preset") {
    // A preset that has since been removed falls back to the house theme rather than discarding the saved custom themes.
    return { version: 2, themes: themes as CustomTheme[], selection: { kind: "preset", id: Object.hasOwn(palettes, selected.id) ? selected.id as Palette : DEFAULT_PALETTE } };
  }
  if (selected.kind !== "custom" || !themes.some((theme) => theme!.id === selected.id)) return null;
  return { version: 2, themes: themes as CustomTheme[], selection: { kind: "custom", id: selected.id } };
}
export function canUseCustomTheme(plus: boolean, signedIn: boolean): boolean { return plus && signedIn; }
export function activeCustomTheme(library: ThemeLibrary, plus: boolean): CustomTheme | null {
  return plus && library.selection.kind === "custom" ? library.themes.find((theme) => theme.id === library.selection.id) ?? null : null;
}
