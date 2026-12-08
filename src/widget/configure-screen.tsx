import { useEffect, useState } from "react";
import { BackHandler, Pressable, StatusBar, Switch, Text, View } from "react-native";
import type { WidgetConfigurationScreenProps } from "react-native-android-widget";
import { readUpNext, readWidgetBackground, writeWidgetBackground } from "./up-next-data";
import { UpNextWidget } from "./up-next-widget";

const BG = "#111214";
const SURFACE = "#1B1C1F";
const BORDER = "#2A2B30";
const TEXT = "#F4F4F5";
const MUTED = "#A1A1AA";
const ACCENT = "#FF5C8A";

/**
 * The widget's own Settings, opened by holding the Up Next widget on the home screen. It runs in a small activity of its
 * own, outside the app, so it carries its own colours rather than the app's theme. Each change redraws the widget at once.
 */
export function UpNextConfigureScreen({ widgetInfo, renderWidget, setResult }: WidgetConfigurationScreenProps) {
  const [background, setBackground] = useState<boolean | null>(null);

  useEffect(() => { void readWidgetBackground(widgetInfo.widgetId).then(setBackground); }, [widgetInfo.widgetId]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setResult("ok"); return true; });
    return () => sub.remove();
  }, [setResult]);

  const change = async (next: boolean) => {
    setBackground(next);
    await writeWidgetBackground(widgetInfo.widgetId, next);
    renderWidget(<UpNextWidget snapshot={await readUpNext()} background={next} width={widgetInfo.width} height={widgetInfo.height} />);
  };

  return <View style={{ flex: 1, backgroundColor: BG, padding: 20, paddingTop: 56, gap: 20 }}>
    <StatusBar barStyle="light-content" backgroundColor={BG} />
    <View style={{ gap: 4 }}>
      <Text accessibilityRole="header" style={{ color: TEXT, fontSize: 24, fontWeight: "700" }}>Up Next widget</Text>
      <Text style={{ color: MUTED, fontSize: 14 }}>Changes show on your home screen straight away.</Text>
    </View>
    <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderRadius: 18, backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: TEXT, fontSize: 16, fontWeight: "600" }}>Background</Text>
        <Text style={{ color: MUTED, fontSize: 13 }}>The grainy backdrop behind your shows. Turn it off to see your wallpaper instead.</Text>
      </View>
      <Switch accessibilityLabel="Background" value={background ?? false} disabled={background === null} onValueChange={(next) => void change(next)} thumbColor="#FFFFFF" trackColor={{ true: ACCENT, false: BORDER }} />
    </View>
    <View style={{ flex: 1 }} />
    <Pressable accessibilityRole="button" onPress={() => setResult("ok")} style={({ pressed }) => ({ height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 })}>
      <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "700" }}>Done</Text>
    </Pressable>
  </View>;
}
