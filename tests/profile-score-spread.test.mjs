import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { chartMotionMock, jsxRuntime, loadModule, reactMock, reactNativeMock, transpile } from "./helpers/chart-mocks.mjs";

const scoreFormat = loadModule("src/data/score-format.ts", { react: { useSyncExternalStore: (_subscribe, get) => get() } });
const scoreSpreadModule = loadModule("src/data/score-spread.ts", { "./score-format": scoreFormat });
const { scoreSpread, spreadIndex, spreadPosition, spreadValues, spreadAverageLabel } = scoreSpreadModule;

const library = (scores) => scores.map((score, id) => ({ id, title: "Show " + id, score, status: null }));

function spread(scores, { picked = null, format = "POINT_10_DECIMAL", title } = {}) {
  const exports = {};
  const modules = {
    "react/jsx-runtime": jsxRuntime,
    react: reactMock,
    "react-native": reactNativeMock,
    "react-native-gesture-handler": { GestureDetector: "GestureDetector" },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "./chart-motion": chartMotionMock({ picked }),
    "../data/rating-buckets": loadModule("src/data/rating-buckets.ts"),
    "../data/score-format": scoreFormat,
    "../data/score-spread": scoreSpreadModule,
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: { surface: "#111111", border: "#333333", text: "#ffffff", muted: "#888888", accent: "#F2C14E" } }) },
  };
  vm.runInNewContext(transpile("src/components/profile-score-spread.tsx"), { exports, require: (name) => modules[name] ?? {}, Math, Number, String });
  const tree = exports.ProfileScoreSpread({ library: library(scores), format, title });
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

test("each rating system gets a bar per value it can give: 100 points, 91 tenths, 10, 5 stars or 3 smileys", () => {
  const values = (format) => [...spreadValues(format)];
  assert.equal(values("POINT_100").length, 100);
  assert.deepEqual([values("POINT_100")[0], values("POINT_100").at(-1)], [0.1, 10]);
  assert.equal(values("POINT_10_DECIMAL").length, 91);
  assert.deepEqual([values("POINT_10_DECIMAL")[0], values("POINT_10_DECIMAL")[1], values("POINT_10_DECIMAL").at(-1)], [1, 1.1, 10]);
  assert.equal(values("POINT_10").length, 10);
  assert.deepEqual(values("POINT_5"), [2, 4, 6, 8, 10]);
  assert.deepEqual(values("POINT_3"), [3.5, 6, 8.5]);
});

test("coarse systems label every bar; fine ones are histograms labelled at whole numbers", () => {
  const marks = (format) => scoreSpread([], format).columns.flatMap((column) => column.mark == null ? [] : [column.mark]).join(" ");
  assert.equal(marks("POINT_3"), "🙁 😐 🙂");
  assert.equal(marks("POINT_5"), "1★ 2★ 3★ 4★ 5★");
  assert.equal(marks("POINT_10"), "1 2 3 4 5 6 7 8 9 10");
  assert.equal(marks("POINT_10_DECIMAL"), "1 2 3 4 5 6 7 8 9 10");
  assert.equal(marks("POINT_100"), "10 20 30 40 50 60 70 80 90 100");
  assert.equal(scoreSpread([], "POINT_10").fine, false);
  const decimal = scoreSpread([], "POINT_10_DECIMAL");
  assert.equal(decimal.fine, true);
  assert.equal(decimal.axis.length, 10);
  assert.equal(decimal.axis[0].at, 0.5 / 91, "1 sits under the first bar");
  assert.equal(decimal.axis.at(-1).at, 90.5 / 91, "10 under the last");
  assert.equal(scoreSpread([], "POINT_100").axis[0].at, 9.5 / 100, "10 sits under the tenth bar");
});

test("each rating is snapped to the format before it is counted", () => {
  assert.equal(spreadValues("POINT_10_DECIMAL")[spreadIndex(9.75, "POINT_10_DECIMAL")], 9.8, "an old quarter point counts as 9.8");
  assert.equal(spreadValues("POINT_10_DECIMAL")[spreadIndex(9.25, "POINT_10_DECIMAL")], 9.3);
  assert.equal(spreadIndex(0.5, "POINT_10_DECIMAL"), 0, "below the scale's 1.0 is kept on the chart");
  assert.equal(spreadIndex(0.1, "POINT_100"), 0, "1/100");
  assert.equal(spreadIndex(10, "POINT_100"), 99, "100/100");
  assert.equal(spreadIndex(8.25, "POINT_100"), 82, "a quarter point rounds to the nearest point (83)");
  for (const empty of [null, undefined, 0, -1, Number.NaN]) assert.equal(spreadIndex(empty, "POINT_10"), null);

  const scores = library([8.3, 8.9, 9, 6.5, 3, 10, 9.75, null, 0]);
  const countAt = (format, score) => scoreSpread(scores, format).columns.find((column) => column.score === score)?.count;
  assert.equal(countAt("POINT_10_DECIMAL", 8.3), 1);
  assert.equal(countAt("POINT_10_DECIMAL", 9.8), 1, "9.75 lands on 9.8");
  assert.equal(countAt("POINT_10_DECIMAL", 8), 0, "8.3 is not counted as 8");
  assert.equal(countAt("POINT_100", 8.9), 1, "89/100");
  const counts = (format) => scoreSpread(scores, format).columns.map((column) => column.count).join(",");
  assert.equal(counts("POINT_10"), "0,0,1,0,0,0,1,1,2,2", "6.5 rounds to 7, 8.3 to 8, 8.9 to 9, 9.75 to 10");
  assert.equal(counts("POINT_5"), "0,1,1,2,3", "3 is 2 stars, 6.5 is 3, 8.3 and 8.9 are 4, 9, 9.75 and 10 are 5");
  assert.equal(counts("POINT_3"), "1,0,6", "AniList frowns at 35 and under and smiles above 60");
  assert.equal(scoreSpread(scores, "POINT_10_DECIMAL").rated, 7, "unrated titles are left out");
});

test("the average reads in the format and sits over its bar", () => {
  assert.equal(spreadAverageLabel(8.14, "POINT_100"), "81");
  assert.equal(spreadAverageLabel(8.14, "POINT_10_DECIMAL"), "8.1");
  assert.equal(spreadAverageLabel(8.14, "POINT_10"), "8.1");
  assert.equal(spreadAverageLabel(8.14, "POINT_5"), "4.1★");
  assert.equal(spreadAverageLabel(8.14, "POINT_3"), "🙂");
  const tens = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(spreadPosition(8, tens), 0.75, "8 is the middle of the 8 bar");
  assert.equal(spreadPosition(6, [2, 4, 6, 8, 10]), 0.5, "3 stars is the middle bar");
  assert.equal(spreadPosition(12, tens), 1, "kept on the chart");
  assert.equal(spreadPosition(0, tens), 0);
});

test("the spread labels the most given bar's count, pins the average and sums itself up in one label", () => {
  const { texts, bars, label } = spread([9, 9, 9, 8.5, 8.5, 8, 7, 6]);
  assert.equal(bars, 5, "one bar per value with ratings in it");
  assert.equal(texts.filter((text) => text === "3").length, 2, "the axis 3 and the peak's count");
  assert.ok(texts.includes("avg 8.1"));
  assert.ok(texts.includes("Rating Distribution"), "the default heading");
  assert.ok(texts.includes("1") && texts.includes("10") && !texts.includes("8.5"), "the axis is labelled at whole numbers only");
  assert.equal(label, "8 ratings, most often 9.0 out of 10, average 8.1. 9.0 out of 10: 3, 8.5 out of 10: 2, 8.0 out of 10: 1");
});

test("a coarse scale lists every bar with ratings in its summary", () => {
  assert.equal(spread([9, 9, 7], { format: "POINT_10" }).label, "3 ratings, most often 9 out of 10, average 8.3. 7 out of 10: 1, 9 out of 10: 2");
});

test("a heading can be left out when the page already has one", () => {
  assert.ok(!spread([8], { title: null }).texts.includes("Rating Distribution"));
});

test("stars and smileys show as such, average included", () => {
  const stars = spread([10, 8, 8, 6], { format: "POINT_5" });
  assert.equal(stars.bars, 3);
  assert.ok(stars.texts.includes("avg 4.0★"));
  assert.match(stars.label, /most often 4 stars out of 5/);
  const smileys = spread([9, 8, 5, 2], { format: "POINT_3" });
  assert.equal(smileys.bars, 3);
  assert.ok(smileys.texts.includes("🙂") && smileys.texts.includes("🙁"));
  assert.match(smileys.label, /most often Liked/);
});

test("an empty library has no pin and no peak", () => {
  const { texts, bars, label } = spread([]);
  assert.equal(bars, 0);
  assert.ok(!texts.some((text) => text.startsWith("avg")));
  assert.equal(label, "No ratings yet");
});

test("tapping a bar names its rating and count under the axis, in place of the average", () => {
  const { texts } = spread([9, 9, 9, 8.5, 8.5, 8, 7, 6], { picked: 80 });
  assert.ok(texts.includes("9.0 · 3"), "the tapped bar's rating and count");
  assert.ok(!texts.includes("avg 8.1"), "the average pin gives way");
  assert.equal(texts.filter((text) => text === "3").length, 1, "so does the peak's own count label; only the axis 3 is left");
  assert.ok(spread([8.5, 8.5], { picked: 84, format: "POINT_100" }).texts.includes("85 · 2"));
  assert.ok(spread([9.75], { picked: 88 }).texts.includes("9.8 · 1"), "a quarter point is counted in its snapped bar");
});

test("a tapped bar with nothing in it reads as zero rather than disappearing", () => {
  const { texts } = spread([9, 8], { picked: 0, format: "POINT_10" });
  assert.ok(texts.includes("1 · 0"));
});
