import { Image } from "expo-image";
import type { StyleProp, ImageStyle } from "react-native";

const WORDMARK = require("../../assets/brand/wordmark.png");
/** The artwork's width over its height (assets/brand/wordmark.png, drawn by scripts/brand-art.py). */
const ASPECT = 1200 / 153;

/**
 * "besto friendo" in the brand wordmark's own letterforms. A white drawing tinted
 * with `color`, so it takes any theme's logo colour. `size` is its height.
 */
export function Wordmark({ color, size = 18, style }: { color: string; size?: number; style?: StyleProp<ImageStyle> }) {
  return <Image source={WORDMARK} tintColor={color} contentFit="contain" accessibilityLabel="Besto Friendo" accessibilityRole="image"
    cachePolicy="memory" transition={0} style={[{ width: Math.round(size * ASPECT), height: size }, style]} />;
}
