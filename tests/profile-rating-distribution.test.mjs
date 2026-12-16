import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { chartMotionMock, jsxRuntime, loadModule, reactMock, reactNativeMock, textsOf, transpile } from "./helpers/chart-mocks.mjs";

const scoreFormat = loadModule("src/data/score-format.ts", { react: { useSyncExternalStore: (_subscribe, get) => get() } });
const scoreSpread = loadModule("src/data/score-spread.ts", { "./score-format": scoreFormat });
const profileStats = loadModule("src/data/profile-stats.ts");
const WIDTH = 364;

const library = (entries) => entries.map(([score, status = null], id) => ({ id, title: "Show " + id, score, status, watched: 0, episodes: 0 }));

/** Renders the Analytics rating chart as plain data, with the chart measured at WIDTH. */
function render(entries, { format = "POINT_10_DECIMAL", selected = null, onSelect = () => undefined } = {}) {
  const exports = {};
  const modules = {
    "react/jsx-runtime": jsxRuntime,
    react: { ...reactMock, useState: (init) => [typeof init === "number" ? WIDTH : init, () => undefined] },
    "react-native": reactNativeMock,
    "../data/languages": { useStrings: () => (key) => key },
    "../data/profile-stats": profileStats,
    "../data/score-format": { ...scoreFormat, useScoreFormat: () => format },
    "../data/score-spread": scoreSpread,
    "../design/ui": { useUI: () => ({ c: { border: "#333333", text: "#ffffff", muted: "#888888", accent: "#F2C14E" }, s: { small: {} } }) },
    "../design/motion": { Pop: "Pop" },
    "./chart-motion": chartMotionMock(),
  };
  vm.runInNewContext(transpile("src/components/profile-stats.tsx"), { exports, require: (name) => modules[name] ?? {}, Math, Number, String });
  const tree = exports.ProfileRatingDistribution({ library: library(entries), selected, onSelect });
  const slots = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === "Pressable") slots.push(node);
    walk(node.props?.children);
  };
  walk(tree);
  return { tree, slots, texts: textsOf(tree) };
}

const style = (slot) => slot.props.style({ pressed: false });
// The bar is the column's only child view with a height of its own.
const barOf = (slot) => {
  const column = slot.props.children.props.children;
  return { column, bar: [column.props.children].flat().find((child) => child && typeof child === "object") };
};

test("a fine scale draws equal bars on whole pixels, edge to edge, with a hairline between them", () => {
  const { slots } = render([[8.3, "completed"], [9, "watching"], [9, "dropped"], [6.5, "on_hold"]]);
  assert.equal(slots.length, 91, "one bar per tenth");
  const onPixel = (value) => Number.isInteger(value * 2);
  let right = 0;
  for (const slot of slots) {
    const { left, width, position } = style(slot);
    assert.equal(position, "absolute");
    assert.ok(onPixel(left) && onPixel(width), "slots start and end on whole physical pixels");
    assert.equal(left, right, "each slot starts where the one before it ends, so taps land on the bar drawn there");
    right = left + width;
  }
  assert.equal(right, WIDTH, "the slots fill the chart");
  const widths = new Set(slots.map((slot) => barOf(slot).column.props.style.width));
  assert.ok([...widths].every((width) => width < WIDTH / 91), "every bar leaves a gap before the next");
  assert.ok(Math.max(...widths) - Math.min(...widths) <= 0.5, "bars differ by at most one physical pixel");
});

test("a fine bar is one column split by colour, rounded only at the top", () => {
  const { slots } = render([[9, "watching"], [9, "dropped"], [9, "completed"], [9, "completed"], [9]]);
  const nine = slots.find((slot) => slot.key === "9" || slot.key === 9);
  const { bar } = barOf(nine);
  const style = bar.props.style;
  assert.equal(style.overflow, "hidden", "segments are clipped to the bar");
  assert.equal(style.borderTopLeftRadius, 1.5);
  assert.equal(style.borderTopRightRadius, 1.5);
  assert.equal(style.borderRadius, undefined, "the bottom stays square on the baseline");
  const segments = [bar.props.children.props.children].flat(Infinity).filter((child) => child && typeof child === "object");
  assert.deepEqual(segments.map((segment) => segment.props.style.backgroundColor), ["#5AA9F0", "#4CD79B", "#F7796B", "#858A94"], "watching, completed, dropped, no status");
  assert.deepEqual(segments.map((segment) => segment.props.style.flex), [1, 2, 1, 1], "each segment takes its share of the bar");
  for (const segment of segments) assert.ok(segment.props.style.borderRadius == null && segment.props.style.borderTopLeftRadius == null && segment.props.style.marginTop == null, "segments are square with no gaps");
});

test("empty fine bars leave only the baseline, and the axis labels whole numbers under their bars", () => {
  const { slots, texts } = render([[7]]);
  const empty = slots.filter((slot) => !barOf(slot).bar);
  assert.equal(empty.length, 90);
  assert.deepEqual(texts.filter((text) => /^\d+(\.0)?$/.test(text)).length, 10, "1 to 10");
  assert.ok(texts.includes("Tap a bar to see its rating and anime"));
});

test("tapping a fine bar selects its score and dims the rest", () => {
  const picked = [];
  const { slots, texts } = render([[9, "completed"], [9, "completed"], [8]], { selected: 9, onSelect: (score) => picked.push(score) });
  const nine = slots.findIndex((slot) => slot.props.accessibilityState.selected);
  assert.equal(nine, 80, "9.0 is the 81st tenth");
  slots[nine].props.onPress();
  assert.deepEqual(picked, [9]);
  assert.equal(barOf(slots[nine]).column.props.style.opacity, 1);
  assert.equal(barOf(slots[70]).column.props.style.opacity, 0.4);
  assert.ok(texts.some((text) => text.startsWith("9.0") && text.endsWith("2 anime")));
  assert.match(slots[nine].props.accessibilityLabel, /^Show anime rated 9\.0.*: 2$/);
});

test("coarse scales keep a labelled flex column per value", () => {
  for (const [format, count] of [["POINT_10", 10], ["POINT_5", 5], ["POINT_3", 3]]) {
    const { slots } = render([[9, "completed"], [6, "dropped"]], { format });
    assert.equal(slots.length, count);
    for (const slot of slots) {
      assert.equal(style(slot).flex, 1, format + " columns share the width");
      const { bar } = barOf(slot);
      assert.equal(bar.props.style.overflow, "hidden");
      assert.equal(bar.props.style.borderRadius, undefined, "only the top is rounded");
    }
  }
});
