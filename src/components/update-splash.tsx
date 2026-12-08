import { useEffect, useState } from "react";
import { Animated, Image, Platform, Text, View } from "react-native";
import { useUpdates } from "expo-updates";
import { useUI } from "../design/ui";

const WORDMARK = require("../../assets/brand/splash-mark.png");
// The launch screen draws the mark 128 wide (app.json, expo-splash-screen); the file is square.
const WORDMARK_WIDTH = 128;
const WORDMARK_HEIGHT = 128;
const BAR_WIDTH = 120;

/**
 * The launch screen again, with a progress bar under the mark, while a new update found just after
 * launch downloads (launch-update). The mark sits where the launch screen has it.
 */
export function UpdateSplash({ background }: { background: string }) {
  const { c } = useUI();
  const { downloadProgress } = useUpdates();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(progress, { toValue: Math.max(0.04, Math.min(1, downloadProgress ?? 0)), duration: 160, useNativeDriver: Platform.OS !== "web", isInteraction: false });
    animation.start();
    return () => animation.stop();
  }, [downloadProgress, progress]);
  return <View accessibilityRole="progressbar" accessibilityLabel="Updating Besto Friendo" accessibilityValue={{ min: 0, max: 100, now: Math.round((downloadProgress ?? 0) * 100) }} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: background, alignItems: "center", justifyContent: "center", zIndex: 100, elevation: 100 }}>
    <Image source={WORDMARK} style={{ width: WORDMARK_WIDTH, height: WORDMARK_HEIGHT }} />
    <View style={{ position: "absolute", top: "50%", marginTop: WORDMARK_HEIGHT / 2 + 28, alignItems: "center", gap: 10 }}>
      <View style={{ width: BAR_WIDTH, height: 3, borderRadius: 2, backgroundColor: "#FFFFFF1F", overflow: "hidden" }}>
        <Animated.View style={{ width: BAR_WIDTH, height: 3, borderRadius: 2, backgroundColor: (c.accentFill ?? c.accent), transformOrigin: "left center", transform: [{ scaleX: progress }] }} />
      </View>
      <Text style={{ color: "#FFFFFF99", fontSize: 12, fontWeight: "600" }}>Updating</Text>
    </View>
  </View>;
}
