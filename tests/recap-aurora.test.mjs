import test from "node:test";
import assert from "node:assert/strict";
import { jsxRuntime, loadModule, reactMock } from "./helpers/chart-mocks.mjs";

function setup() {
  const effects = [];
  let animations = 0;
  const colors = loadModule("src/data/chart-colors.ts");
  const exports = loadModule("src/components/recap-sections.tsx", {
    react: { ...reactMock, useEffect: (fn) => effects.push(fn) },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", Text: "Text", StyleSheet: { absoluteFill: { position: "absolute" } } },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "../design/ui": { useUI: () => ({ c: { surface: "#1B1D20" }, s: {} }) },
    "../design/aurora": { Aurora: "Aurora" }, "../design/grain": { Grain: "Grain" }, "../data/chart-colors": colors,
  });
  return { ...exports, effects, animations: () => animations };
}

function aurora({ reducedMotion = false } = {}) {
  const effects = [];
  let animations = 0;
  const exports = loadModule("src/design/aurora.tsx", {
    react: { ...reactMock, useEffect: (fn) => effects.push(fn) },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", StyleSheet: { absoluteFill: { position: "absolute" } } },
    "expo-image": { Image: "Image" },
    "react-native-reanimated": { default: { View: "AnimatedView" }, useSharedValue: () => ({ value: 0 }), useAnimatedStyle: (fn) => fn(), cancelAnimation: () => {}, withRepeat: () => {}, withTiming: () => { animations++; }, Easing: { inOut: () => {}, sin: () => {} } },
    "./motion": { useReducedMotion: () => reducedMotion },
  });
  const run = (props) => { const tree = exports.Aurora(props); effects.splice(0).forEach((effect) => effect()); return tree; };
  return { run, animations: () => animations };
}
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children)];
}

test("recap content sections use plain surfaces", () => {
  const s = setup();
  const card = s.RecapSectionCard({ children: "Stats", accessibilityLabel: "Watch stats" });
  assert.equal(card.type, "View");
  assert.equal(card.props.style[0].backgroundColor, "#1B1D20");
  assert.equal(card.props.accessibilityLabel, "Watch stats");
  assert.equal(card.props.children, "Stats");
});

test("recap surfaces pass their palette and motion to the aurora, with grain over it", () => {
  const s = setup();
  const card = s.RecapCardSurface({ accent: "#87B8FF", palette: ["#87B8FF", "#86EFAC"], animated: false, children: "Stats" });
  const glow = nodes(card).find((node) => node.type === "Aurora");
  assert.deepEqual(glow.props.colors, ["#87B8FF", "#86EFAC"]);
  assert.equal(glow.props.animated, false);
  assert.ok(nodes(card).some((node) => node.type === "Grain"));
  const plain = s.RecapCardSurface({ accent: "#F5C542", children: "Stats" });
  assert.equal(nodes(plain).find((node) => node.type === "Aurora").props.colors[0], "#F5C542", "the accent leads the default colours");
});

test("aurora glows take the colours in turn and only drift when animated without reduced motion", () => {
  const still = aurora();
  const glows = (tree) => JSON.parse(JSON.stringify(nodes(tree).filter((node) => node.props?.glow).map((node) => node.props.color)));
  assert.deepEqual(glows(still.run({ colors: ["#87B8FF", "#FF887C"] })), ["#87B8FF", "#FF887C", "#87B8FF"]);
  assert.equal(still.animations(), 0);
  const moving = aurora();
  moving.run({ colors: ["#87B8FF"], animated: true });
  assert.equal(moving.animations(), 1);
  const reduced = aurora({ reducedMotion: true });
  reduced.run({ colors: ["#87B8FF"], animated: true });
  assert.equal(reduced.animations(), 0);
});

test("the busiest month has the most episodes a day, counting the current month up to today", () => {
  const { MonthlyBars } = setup();
  const now = new Date(2026, 2, 10, 12);
  const months = (jan, feb, mar) => [{ key: "2025-01", label: "Jan", episodes: jan }, { key: "2025-02", label: "Feb", episodes: feb }, { key: "2025-03", label: "Mar", episodes: mar }];
  assert.equal(MonthlyBars({ rows: months(32, 32, 10), now }).props.aside, "Busiest: Feb · 1.1 a day");
  assert.equal(MonthlyBars({ rows: months(31, 29, 10), now }).props.aside, "Busiest: Feb · 1.0 a day", "29 in 28 days beats 31 in 31");
  assert.equal(MonthlyBars({ rows: months(40, 28, 10), now }).props.aside, "Busiest: Jan · 1.3 a day");
  assert.equal(MonthlyBars({ rows: months(0, 0, 0), now }).props.aside, undefined);
  const thisYear = [{ key: "2026-02", label: "Feb", episodes: 56 }, { key: "2026-03", label: "Mar", episodes: 30 }];
  assert.equal(MonthlyBars({ rows: thisYear, now }).props.aside, "Busiest: Mar · 3.0 a day", "30 in the 10 days of March so far");
});
