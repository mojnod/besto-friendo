import { useState, type ReactNode } from "react";
import { Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useStrings } from "../data/languages";
import { useUI } from "../design/ui";
import { postLinkColor } from "./anilist-text";
import { withAlpha } from "../data/chart-colors";
import { isPostExpanded, measuredPostHeight, postCollapse, rememberPostHeight, setPostExpanded } from "../data/post-collapse";

const FADE = 72;

/**
 * A feed post's body, cut at a fixed height with a fade and "See more" when it runs long. The body is laid out at full
 * height inside the clip and measured there, so pictures that load later and change its height are caught. Taps on
 * the body itself keep doing what they did; only the button expands. On the post's own page it is shown whole.
 */
export function CollapsiblePostBody({ id, detail = false, background, children }: {
  /** The post's stable key: what is remembered as expanded. */
  id: string;
  detail?: boolean;
  /** The card's colour behind the body, which the fade runs into. */
  background: string | undefined;
  children: ReactNode;
}) {
  const { c } = useUI();
  const t = useStrings();
  const [height, setHeight] = useState(() => ({ id, value: measuredPostHeight(id) }));
  const [expanded, setExpanded] = useState(() => ({ id, value: isPostExpanded(id) }));
  if (detail) return <>{children}</>;
  const measured = height.id === id ? height.value : measuredPostHeight(id);
  const open = expanded.id === id ? expanded.value : isPostExpanded(id);
  const state = postCollapse(measured, open);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    if (next <= 0 || next === measured) return;
    rememberPostHeight(id, next);
    setHeight({ id, value: next });
  };
  // A fade needs a see-through start, so only plain hex colours get one.
  const clear = background ? withAlpha(background, 0) : undefined;
  const toggle = () => {
    setPostExpanded(id, !open);
    setExpanded({ id, value: !open });
  };
  return <>
    <View style={state.maxHeight === undefined ? undefined : { maxHeight: state.maxHeight, overflow: "hidden" }}>
      <View onLayout={onLayout} style={{ flexShrink: 0 }}>{children}</View>
      {state.clipped && background && clear !== background && <LinearGradient pointerEvents="none" colors={[clear!, background]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: FADE }} />}
    </View>
    {state.button && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={toggle} hitSlop={8}
      style={({ pressed }) => ({ alignSelf: "flex-start", minHeight: 32, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ color: postLinkColor(c.background), fontSize: 14, fontWeight: "600" }}>{t(open ? "See less" : "See more")}</Text>
    </Pressable>}
  </>;
}
