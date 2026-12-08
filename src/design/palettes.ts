// Mobile semantic tokens derived from the website's selectable palette identities.
// Artwork has its own colours; interface colours must come from these roles.
export type ThemeColors = {
  background: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
  accentSoft: string;
  secondarySurface: string;
  warmSurface: string;
  hero: string;
  heroText: string;
  heroMuted: string;
  heroAccent: string;
  accentText: string;
  /**
   * The solid behind primary buttons, when it differs from `accent`. One red cannot both read as text on a dark card and
   * carry a white label, so a palette with white button labels sets a deeper fill here. `accentText` sits on it.
   */
  accentFill?: string;
  /** Text links ("See All", "Rate Some Titles"); `accent` when unset. */
  link?: string;
  /** A raised card's outline and its slightly brighter top edge, which give dark cards depth; no outline when unset. */
  edge?: string;
  edgeTop?: string;
  /** A raised card's fill when it should read as glass over the page: a translucent white, so whatever sits behind
   *  the card (a gradient, artwork) shows faintly through. Keep it no brighter than `surface`, which the contrast
   *  checks are run against. `surface` when unset. */
  glass?: string;
  /** Errors and destructive actions; readable on this palette's background and surface. */
  error: string;
  /** Custom-theme roles; presets keep their original values and rendering. */
  secondaryAccent?: string;
  navigationSelected?: string;
  navigationBackground?: string;
  navigationIcon?: string;
  icon?: string;
  logo?: string;
  accentPressed?: string;
  accentHover?: string;
  disabledSurface?: string;
  success?: string;
  warning?: string;
  artworkAccent?: string;
};
function dark(
  background: string,
  surface: string,
  accent: string,
  soft: string,
): ThemeColors {
  return {
    background,
    surface,
    text: "#F4F2EE",
    muted: "#B5B7BE",
    border: "#41434C",
    accent,
    accentSoft: soft,
    secondarySurface: surface,
    warmSurface: surface,
    hero: "#25272F",
    heroText: "#F4F2EE",
    heroMuted: "#C3C4CB",
    heroAccent: accent,
    accentText: "#15171C",
    error: "#E76565",
  };
}
function light(
  background: string,
  text: string,
  accent: string,
  soft: string,
): ThemeColors {
  return {
    background,
    surface: "#FFFCF8",
    text,
    muted: "#625F66",
    border: "#DAD4CC",
    accent,
    accentSoft: soft,
    secondarySurface: "#ECE7E0",
    warmSurface: "#F0E3D8",
    hero: text,
    heroText: "#FFFCF8",
    heroMuted: "#E1DCE1",
    heroAccent: "#FFCE70",
    accentText: "#FFFFFF",
    error: "#B42A2A",
  };
}
export const palettes = {
  // The house theme, in the Besto Friendo brand colours: Ink Black page, a true red accent, Paper White text and Slate
  // Blue for the deeper surfaces. The brand's Akira Red (#C8102E) is too deep to read as text on black, so links and
  // highlights use the same hue lifted to #F23535 (4.5:1 on the cards); filled brand art keeps the deep red.
  // Its id stays "classic" so a saved choice keeps working.
  classic: {
    label: "Besto",
    dark: true,
    // Red is kept for what you act on (buttons, likes, the active tab); links and tags stay neutral, and cards sit a
    // step above the page with a faint edge so the screen has depth instead of black on black.
    colors: {
      ...dark("#0B0B0D", "#151518", "#F25C61", "#2A1517"),
      text: "#F2F3F5", muted: "#B4B7BF", border: "#26262C", secondarySurface: "#212126",
      accentFill: "#D63A40", accentText: "#FFFFFF", link: "#F2F3F5",
      glass: "rgba(255,255,255,0.035)", edge: "rgba(255,255,255,0.06)", edgeTop: "rgba(255,255,255,0.13)",
      hero: "#4B5D73", heroMuted: "#E3E8EF", heroAccent: "#FFC7C7",
    },
  },
} as const;
export type Palette = keyof typeof palettes;
export const DEFAULT_PALETTE: Palette = "classic";

/**
 * The light base Theme Studio builds a light custom theme on. It is not offered as a theme of its own: Besto Friendo
 * ships one house theme, and anything else is made in Theme Studio.
 */
export const LIGHT_BASE: ThemeColors = light("#F2EEE4", "#151515", "#B32E37", "#EEDDD5");
