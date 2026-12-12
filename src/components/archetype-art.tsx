import { useCallback, useEffect, useRef, useState } from "react";
import { type StyleProp, View, type ViewStyle } from "react-native";
import { Image, type ImageStyle } from "expo-image";
import { type ArchetypeId } from "../data/besto-type";

/**
 * Each archetype's character from the waist up, its lower edge already fading to transparent, so it melts into
 * whatever is behind it (assets/besto-type/<id>-half.webp, cut from the full drawings beside them). Bundled: no network.
 */
const ART: Record<ArchetypeId, number> = {
  mastermind: require("../../assets/besto-type/mastermind-half.webp"),
  lorekeeper: require("../../assets/besto-type/lorekeeper-half.webp"),
  philosopher: require("../../assets/besto-type/philosopher-half.webp"),
  empath: require("../../assets/besto-type/empath-half.webp"),
  romantic: require("../../assets/besto-type/romantic-half.webp"),
  "comfort-seeker": require("../../assets/besto-type/comfort-seeker-half.webp"),
  hypebeast: require("../../assets/besto-type/hypebeast-half.webp"),
  dreamer: require("../../assets/besto-type/dreamer-half.webp"),
  "chaos-enjoyer": require("../../assets/besto-type/chaos-enjoyer-half.webp"),
  connoisseur: require("../../assets/besto-type/connoisseur-half.webp"),
  "thrill-seeker": require("../../assets/besto-type/thrill-seeker-half.webp"),
  eccentric: require("../../assets/besto-type/eccentric-half.webp"),
};

/** Every crop is 648 px tall; this is each one's width over its height, so a box is sized before it loads. */
const ASPECT: Record<ArchetypeId, number> = {
  mastermind: 446 / 648, lorekeeper: 605 / 648, philosopher: 464 / 648, empath: 427 / 648,
  romantic: 429 / 648, "comfort-seeker": 346 / 648, hypebeast: 483 / 648, dreamer: 521 / 648,
  "chaos-enjoyer": 434 / 648, connoisseur: 414 / 648, "thrill-seeker": 410 / 648, eccentric: 420 / 648,
};

/**
 * The colour each character wears most, picked from the drawing (the Mastermind's gold trim, the Dreamer's lavender).
 * A Besto Type's gradient takes its second colour from the SECONDARY archetype's character, while the glow behind
 * the main one stays in the main archetype's family colour, so every pairing of two archetypes looks its own.
 */
export const ARCHETYPE_TINT: Record<ArchetypeId, string> = {
  mastermind: "#D4A94C", lorekeeper: "#C79A6E", philosopher: "#9B8FD8", empath: "#E27C9C",
  romantic: "#C2434F", "comfort-seeker": "#E2C9A0", hypebeast: "#EE7A2E", dreamer: "#9C82DA",
  "chaos-enjoyer": "#D04450", connoisseur: "#86A86E", "thrill-seeker": "#D23040", eccentric: "#BCCB3E",
};

/** One archetype's character, `height` tall and as wide as its own proportions. `onReady` fires once it has drawn. */
export function ArchetypeArt({ id, height, onReady, onDisplay, onError, mirror = false, style }: { id: ArchetypeId; height: number; onReady?: () => void; onDisplay?: () => void; onError?: () => void; mirror?: boolean; style?: StyleProp<ImageStyle> }) {
  return <Image source={ART[id]} contentFit="contain" transition={0} onLoad={onReady} onDisplay={onDisplay} onError={onError ?? onReady}
    accessibilityIgnoresInvertColors accessible={false}
    style={[{ height, width: Math.round(height * ASPECT[id]) }, mirror ? { transform: [{ scaleX: -1 }] } : null, style]} />;
}

/**
 * How tall each character stands, in centimetres. Drawn at these relative heights, every head comes out the same size
 * (the Hypebeast and the Chaos Enjoyer are drawn with bigger heads, so they stand shorter), and a pair keeps its true
 * proportions: the Mastermind over the Lorekeeper whichever of them leads.
 */
const STATURE: Record<ArchetypeId, number> = {
  romantic: 186, mastermind: 183, philosopher: 179, eccentric: 174, hypebeast: 169, "chaos-enjoyer": 168,
  "thrill-seeker": 167, connoisseur: 166, dreamer: 165, lorekeeper: 164, "comfort-seeker": 158, empath: 155,
};

/**
 * A Besto Type as its two characters: the main archetype in front on the right, the secondary slightly dimmed and
 * behind on the left, both standing on one line at their true relative heights. Drawn `width` wide. `onReady` fires
 * once BOTH have drawn, so the card holding them can stay hidden until then and never appear with a character missing.
 */
export function ArchetypePair({ primary, secondary, width, onReady, style }: { primary: ArchetypeId; secondary: ArchetypeId; width: number; onReady?: () => void; style?: StyleProp<ViewStyle> }) {
  const height = Math.round(width * 0.72);
  const tallest = Math.max(STATURE[primary], STATURE[secondary]);
  const frontHeight = Math.round(height * STATURE[primary] / tallest);
  const backHeight = Math.round(height * STATURE[secondary] / tallest);
  const loaded = useRef(new Set<string>());
  useEffect(() => { loaded.current = new Set(); }, [primary, secondary]);
  const mark = (which: string) => {
    loaded.current.add(which);
    if (loaded.current.size === 2) onReady?.();
  };
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ width, height }, style]}>
    <ArchetypeArt id={secondary} height={backHeight} onReady={() => mark(`b:${secondary}`)} style={{ position: "absolute", left: 0, top: height - backHeight, opacity: 0.8 }} />
    <ArchetypeArt id={primary} height={frontHeight} onReady={() => mark(`f:${primary}`)} style={{ position: "absolute", right: 0, top: height - frontHeight }} />
  </View>;
}

/**
 * Holds a card back until its characters have drawn, so the card never appears without them. Returns whether the art
 * is ready and the callback to hand over; `key` resets it when the archetypes change.
 */
export function useArtReady(key: string): [boolean, () => void] {
  const [ready, setReady] = useState<string | null>(null);
  const markReady = useCallback(() => setReady(key), [key]);
  return [ready === key, markReady];
}
