import type { ImageSourcePropType } from "react-native";

/**
 * The streaming services Where to Watch can name, found from a link's address (the same domains
 * the admin hub and suggest_streaming_link know). Seven have a logo: white shapes from Simple
 * Icons (CC0), tinted when drawn. The rest have none there, some because the brand asked Simple
 * Icons to remove it (Hulu, Prime Video), so they show their initial in the brand colour.
 *
 * A logo is only ever used to say "watch it here", unaltered apart from its colour.
 */
export type StreamingBrand = { key: string; name: string; color: string; logo: ImageSourcePropType | null; initial: string };

const brand = (key: string, name: string, color: string, logo: ImageSourcePropType | null, initial = name.charAt(0)) => ({ key, name, color, logo, initial });

const BRANDS: [string[], StreamingBrand][] = [
  [["crunchyroll.com"], brand("crunchyroll", "Crunchyroll", "#FF5E00", require("../../assets/streaming/crunchyroll.png"))],
  [["netflix.com"], brand("netflix", "Netflix", "#E50914", require("../../assets/streaming/netflix.png"))],
  [["bilibili.tv", "bilibili.com"], brand("bilibili", "Bilibili", "#00A1D6", require("../../assets/streaming/bilibili.png"))],
  [["youtube.com", "youtu.be"], brand("youtube", "YouTube", "#FF0000", require("../../assets/streaming/youtube.png"))],
  [["apple.com"], brand("appletv", "Apple TV", "#000000", require("../../assets/streaming/appletv.png"))],
  [["tubi.tv", "tubitv.com"], brand("tubi", "Tubi", "#7408FF", require("../../assets/streaming/tubi.png"))],
  [["paramountplus.com"], brand("paramountplus", "Paramount+", "#0064FF", require("../../assets/streaming/paramountplus.png"))],
  [["hulu.com"], brand("hulu", "Hulu", "#1CE783", null)],
  [["primevideo.com", "amazon.com", "amazon.co.uk", "amazon.ca", "amazon.com.au"], brand("primevideo", "Prime Video", "#00A8E1", null, "P")],
  [["hidive.com"], brand("hidive", "HIDIVE", "#00AEEF", null)],
  [["disneyplus.com"], brand("disneyplus", "Disney+", "#113CCF", null, "D+")],
  [["max.com", "hbomax.com"], brand("max", "Max", "#002BE7", null)],
  [["peacocktv.com"], brand("peacock", "Peacock", "#000000", null)],
  [["retrocrush.tv"], brand("retrocrush", "RetroCrush", "#E03A3E", null)],
  [["pluto.tv"], brand("plutotv", "Pluto TV", "#FFF200", null)],
  [["adultswim.com"], brand("adultswim", "Adult Swim", "#000000", null, "AS")],
  [["crackle.com"], brand("crackle", "Crackle", "#F6A800", null)],
];

/** The service a link is on, or null for a site not listed here. */
export function streamingBrand(url: string): StreamingBrand | null {
  const match = /^https?:\/\/([^/:?#]+)/i.exec(url.trim());
  if (!match) return null;
  const host = match[1].toLowerCase().replace(/^www\./, "");
  const found = BRANDS.find(([domains]) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)));
  return found ? found[1] : null;
}

function luminance(hex: string): number {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1];
  if (!value) return 0;
  const channel = (offset: number) => {
    const c = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** WCAG contrast between two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The colour to draw a brand in on this background: its own where it shows clearly, the text
 * colour where it would vanish (Apple TV's black on a dark theme, Pluto TV's yellow on a light one).
 * 2.2:1 rather than WCAG's 3:1 for graphics: the service's name is always written beside its mark,
 * so the colour carries nothing on its own, and 3:1 would turn Crunchyroll's orange and Bilibili's
 * blue black on a light theme where they read perfectly well.
 */
export const BRAND_INK_MIN_CONTRAST = 2.2;
export function brandInk(brandColor: string, background: string, text: string): string {
  return contrastRatio(brandColor, background) >= BRAND_INK_MIN_CONTRAST ? brandColor : text;
}
