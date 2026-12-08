import test from "node:test";
import assert from "node:assert/strict";
import { chartMotionMock, jsxRuntime, loadModule, reactMock, reactNativeMock } from "./helpers/chart-mocks.mjs";

const { recapTimeline } = loadModule("src/data/recap-timeline.ts");
const now = Date.parse("2026-10-16T12:00:00Z");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("season timelines fill quiet days and omit future days from an ongoing recap", () => {
  const rows = recapTimeline([{ date: "2026-10-01", episodes: 4 }, { date: "2026-10-03", episodes: 2 }, { date: "2026-12-01", episodes: 99 }], "2026-10-01T00:00:00Z", "2027-01-01T00:00:00Z", "UTC", false, now);
  assert.equal(rows.length, 16);
  assert.deepEqual(plain(rows[1]), { start: "2026-10-02", end: "2026-10-02", episodes: 0, activeDays: 0, estimated: 0 });
  assert.equal(rows.reduce((sum, row) => sum + row.episodes, 0), 6);
  assert.equal(rows.at(-1).end, "2026-10-16");
});

test("weekly year bins keep partial weeks, leap day, episode totals and active-day counts", () => {
  const rows = recapTimeline([{ date: "2024-02-29", episodes: 3 }, { date: "2024-02-29", episodes: 2 }, { date: "2024-12-31", episodes: 1 }], "2024-01-01T00:00:00Z", "2025-01-01T00:00:00Z", "UTC", true, now);
  assert.equal(rows.length, 53);
  assert.equal(rows.reduce((sum, row) => sum + row.episodes, 0), 6);
  assert.equal(rows.reduce((sum, row) => sum + row.activeDays, 0), 2);
  assert.equal(rows.at(-1).start, "2024-12-30");
  assert.equal(rows.at(-1).end, "2024-12-31");
});

test("local dates across a daylight-saving boundary stay consecutive without an extra end date", () => {
  const rows = recapTimeline([{ date: "2026-03-08", episodes: 2 }], "2026-03-07T08:00:00Z", "2026-03-10T07:00:00Z", "America/Los_Angeles", false, now);
  assert.deepEqual(Array.from(rows, (row) => row.start), ["2026-03-07", "2026-03-08", "2026-03-09"]);
  assert.equal(rows[1].episodes, 2);
  assert.deepEqual(plain(recapTimeline([], "bad", "bad", "UTC", false, now)), []);
  assert.deepEqual(plain(recapTimeline([], "2027-01-01", "2028-01-01", "UTC", false, now)), []);
});

function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children)];
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.props?.children) : node == null ? "" : String(node);

test("the animated timeline exposes real counts and a selected bin's date range", () => {
  const motion = chartMotionMock({ picked: 0 });
  const component = loadModule("src/components/recap-activity-timeline.tsx", {
    react: reactMock, "react/jsx-runtime": jsxRuntime,
    "react-native": { ...reactNativeMock, Animated: { View: "AnimatedView" } },
    "expo-image": { Image: "Image" }, "react-native-gesture-handler": { GestureDetector: "GestureDetector" },
    "../data/recap-timeline": { recapTimeline }, "../design/ui": { useUI: () => ({ c: { accent: "#FFCA4B" }, s: {} }) },
    "./chart-motion": motion, "./recap-sections": { RecapSectionCard: "RecapSectionCard" },
  });
  const tree = component.RecapActivityTimeline({ days: [{ date: "2024-01-02", episodes: 4 }], start: "2024-01-01T00:00:00Z", end: "2024-01-09T00:00:00Z", timeZone: "UTC", weekly: true });
  assert.ok(text(tree).includes("4 logged episodes"));
  assert.ok(text(tree).includes("Jan 1–Jan 7"));
  assert.ok(nodes(tree).some((node) => node.type === "AnimatedView" && node.props.style.transform?.[0].scaleY));
  assert.equal(nodes(tree).filter((node) => node.props?.accessibilityLabel?.includes("episodes")).length, 2);
});

test("episodes from watch dates fill their own share of each bin without counting as active days", () => {
  const rows = recapTimeline([{ date: "2024-01-02", episodes: 1 }], "2024-01-01T00:00:00Z", "2024-01-15T00:00:00Z", "UTC", true, now,
    [{ date: "2024-01-02", episodes: 3 }, { date: "2024-01-03", episodes: 3 }, { date: "2024-01-09", episodes: 2 }]);
  assert.deepEqual(plain(rows).map((row) => [row.episodes, row.estimated, row.activeDays]), [[1, 6, 1], [0, 2, 0]]);
});

test("the timeline stacks logged episodes on a lighter part from watch dates, and says which is which", () => {
  const motion = chartMotionMock({ picked: 0 });
  const component = loadModule("src/components/recap-activity-timeline.tsx", {
    react: reactMock, "react/jsx-runtime": jsxRuntime,
    "react-native": { ...reactNativeMock, Animated: { View: "AnimatedView" } },
    "expo-image": { Image: "Image" }, "react-native-gesture-handler": { GestureDetector: "GestureDetector" },
    "../data/recap-timeline": { recapTimeline }, "../design/ui": { useUI: () => ({ c: { accent: "#FFCA4B" }, s: {} }) },
    "./chart-motion": motion, "./recap-sections": { RecapSectionCard: "RecapSectionCard" },
  });
  const tree = component.RecapActivityTimeline({ days: [], estimated: [{ date: "2024-01-02", episodes: 6 }], start: "2024-01-01T00:00:00Z", end: "2024-01-09T00:00:00Z", timeZone: "UTC", weekly: true });
  assert.ok(text(tree).includes("0 logged · 6 from watch dates"));
  assert.ok(text(tree).includes("Lighter bars are shows you added watch dates for"));
  assert.ok(nodes(tree).some((node) => node.props?.accessibilityLabel === "Jan 1 to Jan 7: 0 logged episodes, 6 from watch dates"));
  assert.ok(nodes(tree).some((node) => node.type === "View" && node.props.style?.opacity === 0.28));
});
