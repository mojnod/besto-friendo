import { ActivityIndicator, View, type ColorValue } from "react-native";
import { useUI } from "../design/ui";

/**
 * The one loading animation for pages and sections: a large spinner in the accent colour,
 * never placeholder text. There is deliberately no size option, so every page loads the
 * same way. `label` is what screen readers hear.
 */
export function LoadingSpinner({ label = "Loading", minHeight = 64, align = "center" }: { label?: string; minHeight?: number; align?: "center" | "start" }) {
  const { c } = useUI();
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ minHeight, justifyContent: "center", alignItems: align === "center" ? "center" : "flex-start" }}>
    <ActivityIndicator size="large" color={c.accent} />
  </View>;
}

/**
 * The foot of a list that loads more as you scroll. It always takes the spinner's height and only shows the spinner
 * while loading, so the list never gets shorter when the spinner goes: if it did, a member scrolled to the bottom
 * would see everything jump down before the new rows appear.
 */
export function LoadMoreFooter({ loading, label = "Loading more" }: { loading: boolean; label?: string }) {
  const { c } = useUI();
  return <View accessible={loading} accessibilityRole={loading ? "progressbar" : undefined} accessibilityLabel={loading ? label : undefined} style={{ height: 64, justifyContent: "center", alignItems: "center" }}>
    {loading && <ActivityIndicator size="large" color={c.accent} />}
  </View>;
}

/**
 * The busy state inside a button or a line of text (sending, saving, following), where a
 * page-sized spinner would not fit. Defaults to the accent colour; pass the button's text
 * colour on filled buttons.
 */
export function InlineSpinner({ color, label }: { color?: ColorValue; label?: string }) {
  const { c } = useUI();
  return <ActivityIndicator size="small" color={color ?? c.accent} accessibilityLabel={label} />;
}
