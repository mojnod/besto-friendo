import { Image, StyleSheet, View } from "react-native";

/**
 * Dither over a gradient: each pixel moves one to four colour levels lighter or darker, just enough to
 * hide the bands where the colour steps, without reading as grain. The tile (assets/grain*.png, one per
 * screen density) is both light and dark, so it works on any theme. Place it after the gradients and
 * before the content; it ignores touches and screen readers.
 */
export function Grain({ opacity = 1 }: { opacity?: number }) {
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { opacity }]}>
    <Image source={require("../../assets/grain.png")} resizeMode="repeat" style={{ width: "100%", height: "100%" }} />
  </View>;
}
