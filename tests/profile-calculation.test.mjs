import assert from "node:assert/strict";
import test from "node:test";
import { jsxRuntime, loadModule, reactMock } from "./helpers/chart-mocks.mjs";

const ready = { overall: { confidence: "confident" } };

function render({ viewer = "1", mine = ready, theirs = ready, titles = [{}] } = {}) {
  let calls = 0;
  const profile = { id: "2", name: "Sam", favourites: { anime: [], manga: [], characters: [], staff: [], studios: [] } };
  const { ProfileScreen } = loadModule("src/components/profile-screen.tsx", {
    react: { ...reactMock, useState: initial => reactMock.useState(initial === undefined ? viewer : initial) },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { useWindowDimensions: () => ({ width: 360 }), View: "View", Text: "Text", Pressable: "Button" },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0 }) },
    "react-native-reanimated": { default: {} },
    "expo-router": { useFocusEffect() {} },
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), raised: () => ({}) },
    "../design/fonts": { heavy: () => ({}) },
    "../design/lazy-pages": { useMountedPages: () => [true] },
    "../design/swipe-tab-motion": { useSwipeTabMotion: () => ({}) },
    "../design/scroll-window": { createOffsetStore: () => ({}) },
    "../data/app-data": { useNoticeActions: () => ({}) },
    "../data/anilist/users": { peekUserProfile: () => profile },
    "../data/profile-preview": { getProfilePreview: () => null },
    "../data/blocks": { useBlockedUsers() {}, isBlocked: () => false },
    "../data/chart-colors": { withAlpha: () => "" },
    "../data/quick-log": { getCachedQuickLogLibrary: id => id === "2" ? titles : [{}] },
    "../data/besto-type": {
      useBestoProfile: id => { const value = id === "2" ? theirs : mine; return value === "pending" ? undefined : value; },
      computeCompatibility: () => { calls++; return { percent: 84, band: "high", theyIntroduce: [] }; },
    },
    "./pull-to-refresh": { usePullOffset: () => ({}) },
    "./besto-type-card": { familyColor: () => "#fff", BestoTypeCard: "TypeCard" },
    "./loading-spinner": { InlineSpinner: "Spinner" },
  });
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node?.props) return [];
    if (["Overview", "CalculatingCard"].includes(node.type?.name)) return nodes(node.type(node.props));
    return [node, ...nodes(node.props.children)];
  }
  const tree = nodes(ProfileScreen({ routeId: "2" }));
  return { calls, spinners: tree.filter(n => n.type === "Spinner").length,
    buttons: tree.filter(n => n.type === "Button").map(n => n.props), type: tree.some(n => n.type === "TypeCard") };
}

test("a pending profile shows spinners in the button and both cards without an interim score", () => {
  const loading = render({ theirs: "pending" });
  assert.equal(loading.calls, 0);
  assert.equal(loading.spinners, 3);
  const button = loading.buttons.find(b => b.accessibilityLabel === "Calculating compatibility");
  assert.ok(button.disabled && button.accessibilityState.busy);
  const loaded = render();
  assert.equal(loaded.calls, 1);
  assert.equal(loaded.spinners, 0);
  assert.ok(loaded.type);
  const result = loaded.buttons.find(b => b.accessibilityLabel?.startsWith("84%"));
  assert.equal(result.disabled, false);
  assert.equal(result.style({}).minWidth, button.style({}).minWidth);
});

test("comparison waits independently for the viewer and libraries but stops for unavailable data", () => {
  assert.equal(render({ mine: "pending" }).spinners, 2);
  assert.equal(render({ titles: null }).spinners, 2);
  assert.equal(render({ titles: [] }).spinners, 0);
  assert.equal(render({ viewer: null }).spinners, 0);
  assert.equal(render({ viewer: "2" }).spinners, 0);
  assert.equal(render({ mine: null }).calls, 1);
});
