import { Text, View } from "react-native";
import { Image } from "expo-image";
import { Icon, useUI } from "../design/ui";
import { brandInk, streamingBrand } from "../data/streaming-brands";

/**
 * A streaming service's mark beside its name in Where to Watch: its logo in its colour, or its
 * initial for a service with no logo, or the play icon for a site not listed. Decoration: the
 * button it sits in already says "Watch on <service>".
 */
export function ServiceMark({ url, size = 18 }: { url: string; size?: number }) {
  const { c } = useUI();
  const brand = streamingBrand(url);
  if (!brand) return <Icon name="play-circle-outline" size={size - 1} color={c.accent} />;
  const ink = brandInk(brand.color, c.surface, c.text);
  if (brand.logo) {
    return <Image source={brand.logo} tintColor={ink} contentFit="contain" accessible={false} style={{ width: size, height: size }} />;
  }
  return <View accessible={false} style={{ minWidth: size, height: size, alignItems: "center", justifyContent: "center" }}>
    <Text style={{ color: ink, fontSize: Math.round(size * 0.68), lineHeight: size, fontWeight: "900", letterSpacing: -0.3, includeFontPadding: false }}>{brand.initial}</Text>
  </View>;
}
