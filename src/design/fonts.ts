import { BricolageGrotesque_800ExtraBold } from "@expo-google-fonts/bricolage-grotesque/800ExtraBold";

/**
 * Besto Friendo's display face, Bricolage Grotesque (SIL Open Font License), for big headlines and figures only:
 * the recap share cards and places like them. Body text and controls stay on the system font. Loaded once in the
 * root layout, which holds the launch screen until it is ready, so text never redraws in it after appearing.
 */
export const DISPLAY_FONT = "BricolageGrotesque_800ExtraBold";
export const DISPLAY_FONTS = { [DISPLAY_FONT]: BricolageGrotesque_800ExtraBold };


/**
 * The display face as a style, for a headline or figure outside the share cards (the recap's big numbers and chapter
 * titles, the Besto Type name, the compatibility match, the profile name). The face carries its own weight, so the
 * weight is reset: on Android a custom face beside an inherited bold falls back to the system font.
 */
export const heavy = () => ({ fontFamily: DISPLAY_FONT, fontWeight: "normal" as const });
