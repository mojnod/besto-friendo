import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { chartMotionMock, jsxRuntime, loadModule, reactMock, reactNativeMock, transpile } from "./helpers/chart-mocks.mjs";

function spread(scores, { picked = null } = {}) {
  const stats = {};
  vm.runInNewContext(transpile("src/data/profile-stats.ts"), { exports: stats, require: () => ({ STATUS_OPTIONS: [], statusOptions: [] }), Number, Math, Array, Map, Set, Date });
  const exports = {};
  const modules = {
    "react/jsx-runtime": jsxRuntime,
    react: reactMock,
    "react-native": reactNativeMock,
    "react-native-gesture-handler": { GestureDetector: "GestureDetector" },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "./chart-motion": chartMotionMock({ picked }),
    "../data/rating-buckets": loadModule("src/data/rating-buckets.ts"),
    "../data/profile-stats": stats,
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: { surface: "#111111", border: "#333333", text: "#ffffff", muted: "#888888", accent: "#F2C14E" } }) },
  };
  vm.runInNewContext(transpile("src/components/profile-score-spread.tsx"), { exports, require: (name) => modules[name] ?? {}, Math, Number, String });
  const tree = exports.ProfileScoreSpread({ library: scores.map((score, id) => ({ id, title: "Show " + id, score, status: null })) });
  const texts = [];
  let bars = 0;
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === "Text") texts.push([node.props.children].flat().map((child) => typeof child === "object" ? [child?.props?.children].flat().join("") : child).join(""));
    if (node.type === "LinearGradient") bars++;
    walk(node.props?.children);
  };
  walk(tree);
  return { texts, bars, label: tree.props.accessibilityLabel };
}

test("the spread labels the most given score's count and pins the average, with no header", () => {
  const { texts, bars, label } = spread([9, 9, 9, 8.5, 8.5, 8, 7, 6]);
  assert.equal(bars, 5, "one bar per score that was given");
  assert.ok(!texts.some((text) => text.startsWith("Most often") || text === "Rating spread"));
  assert.ok(texts.includes("3"), "the peak's count");
  assert.ok(texts.includes("avg 8.1"));
  assert.equal(label, "8 ratings, most often 9, average 8.1");
});

test("a tie for most given goes to the higher score, and a scale number under the average pin gives way", () => {
  const { texts, label } = spread([10, 10, 9.5, 9.5, 9, 10, 9.5]);
  assert.match(label, /most often 10,/, "10 and 9.5 both have three");
  assert.ok(texts.includes("avg 9.6"));
  assert.ok(!texts.includes("10"), "the scale 10 under the pin is hidden");
  assert.ok(texts.includes("1") && texts.includes("5"));
});

test("an empty library has no pin and no peak", () => {
  const { texts, bars, label } = spread([]);
  assert.equal(bars, 0);
  assert.ok(!texts.some((text) => text.startsWith("avg") || text.startsWith("Most often")));
  assert.equal(label, "No ratings yet");
});

test("tapping a column names its score and count under the axis, in place of the scale and the average", () => {
  // 37 columns from 1 to 10 in quarter points: index 32 is 9.
  const { texts } = spread([9, 9, 9, 8.5, 8.5, 8, 7, 6], { picked: 32 });
  assert.ok(texts.includes("9 · 3"), "the tapped column's score and count");
  assert.ok(!texts.includes("avg 8.1"), "the average pin gives way");
  assert.ok(!texts.includes("3"), "so does the peak's own count label");
});

test("quarter-point peaks and tapped scores retain both decimal places", () => {
  const scores = [8.25, 8.25, 8.5, 8.75];
  const overview = spread(scores);
  assert.equal(overview.bars, 3);
  assert.match(overview.label, /most often 8\.25,/);
  assert.ok(spread(scores, { picked: 29 }).texts.includes("8.25 · 2"));
  assert.ok(spread(scores, { picked: 31 }).texts.includes("8.75 · 1"));
});

test("a tapped column with nothing in it reads as zero rather than disappearing", () => {
  const { texts } = spread([9, 8], { picked: 0 });
  assert.ok(texts.includes("1 · 0"));
});
