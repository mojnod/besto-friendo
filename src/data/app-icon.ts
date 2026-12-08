import type { ImageSourcePropType } from "react-native";
import BestoAppIcon from "../../modules/besto-app-icon";

/** One launcher icon: the logo or the wordmark, on a dark, white or red tile. */
export type AppIconChoice = { id: string; label: string; source: ImageSourcePropType; group: "logo" | "wordmark" };

/**
 * Every launcher icon. "default" is app.json's own icon (the dark logo); the rest are launcher aliases from
 * plugins/with-app-icon-choices.js, drawn by scripts/brand-art.py. Installed phones keep the alias they picked, so add
 * new ids and never rename one.
 */
export const APP_ICON_CHOICES: readonly AppIconChoice[] = [
  { id: "default", label: "Dark", source: require("../../assets/app-icons/preview-default.png"), group: "logo" },
  { id: "logo_white", label: "White", source: require("../../assets/app-icons/preview-logo-white.png"), group: "logo" },
  { id: "logo_red", label: "Red", source: require("../../assets/app-icons/preview-logo-red.png"), group: "logo" },
  { id: "wordmark_dark", label: "Dark", source: require("../../assets/app-icons/preview-wordmark-dark.png"), group: "wordmark" },
  { id: "wordmark_white", label: "White", source: require("../../assets/app-icons/preview-wordmark-white.png"), group: "wordmark" },
  { id: "wordmark_red", label: "Red", source: require("../../assets/app-icons/preview-wordmark-red.png"), group: "wordmark" },
];

/** False in Expo Go, on the web, and in a development build made before the icon module existed. */
export const canChangeAppIcon = () => BestoAppIcon != null;

export function currentAppIcon(): string | null {
  try { return BestoAppIcon?.getIcon() ?? null; } catch { return null; }
}

/** Saves the pick; the launcher shows it once the app goes to the background. Returns the icon now chosen. */
export function chooseAppIcon(id: string): string {
  if (!BestoAppIcon) throw new Error("This build cannot change its icon.");
  return BestoAppIcon.setIcon(id);
}
