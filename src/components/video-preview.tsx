import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { Icon, useUI } from "../design/ui";
import { FadeImage } from "./fade-image";
import { SkeletonBlock } from "./home-skeletons";

/** Keep the play target usable even if the host cannot serve the thumbnail. */
export function VideoPreview({ url, thumbnail, site, label, visible = true }: {
  url: string; thumbnail: string | null; site: "YouTube" | "Dailymotion"; label: string; visible?: boolean;
}) {
  const { c, s } = useUI();
  const [state, setState] = useState<"wait" | "ok" | "fail">(thumbnail ? "wait" : "fail");
  return <Pressable accessibilityRole="link" accessibilityLabel={label} accessibilityHint={`Opens in ${site}`}
      onPress={() => { void Linking.openURL(url).catch(() => undefined); }}
      style={({ pressed }) => ({ width: "100%", aspectRatio: 16 / 9, borderRadius: 12, overflow: "hidden", backgroundColor: c.surface, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1 })}>
      {thumbnail && state !== "fail" && <FadeImage source={{ uri: thumbnail }} contentFit="cover" priority={visible ? "normal" : "low"} onLoad={() => setState("ok")} onError={() => setState("fail")}
        style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} />}
      {visible && state === "wait" && <SkeletonBlock style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: 0 }} />}
      <View style={{ width: 64, height: 44, borderRadius: 12, backgroundColor: "#000000B3", alignItems: "center", justifyContent: "center" }}>
        <Icon name="play-outline" size={22} color="#FFFFFF" />
      </View>
      <Text style={[s.small, { position: "absolute", right: 10, bottom: 8, color: "#FFFFFF", fontSize: 11, textShadowColor: "#000000", textShadowRadius: 4 }]}>{site}</Text>
    </Pressable>;
}
