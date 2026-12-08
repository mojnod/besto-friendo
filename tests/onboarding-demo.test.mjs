import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load() {
  const source = ts.transpileModule(fs.readFileSync("src/data/onboarding-demo.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Math });
  return exports;
}
const demo = load();
const scores = [9, 8.5, 8, 7.25, 6.5];

test("a show placed at the top scores just above the leader, at the bottom just below the last", () => {
  assert.equal(demo.scoreForSlot(scores, 0), 9.5);
  assert.equal(demo.scoreForSlot(scores, 5), 6);
});

test("a show placed between two rows scores between them, in quarter points", () => {
  assert.equal(demo.scoreForSlot(scores, 2), 8.25);
  assert.equal(demo.scoreForSlot(scores, 3), 7.75);
});

test("the score never leaves the 1 to 10 range", () => {
  assert.equal(demo.scoreForSlot([10, 9.8], 0), 10);
  assert.equal(demo.scoreForSlot([1.2, 1], 2), 1);
});

test("the counter moves smoothly between slots", () => {
  const mid = demo.scoreAtPosition(scores, 1.5);
  assert.ok(mid < demo.scoreForSlot(scores, 1) && mid > demo.scoreForSlot(scores, 2));
  assert.equal(demo.scoreAtPosition(scores, 2), demo.scoreForSlot(scores, 2));
});

test("inserting a show pushes down only the rows at or below it", () => {
  assert.equal(JSON.stringify(demo.rowSlots(5, 2)), JSON.stringify([0, 1, 3, 4, 5]));
  assert.equal(JSON.stringify(demo.rowSlots(3, 0)), JSON.stringify([1, 2, 3]));
  assert.equal(JSON.stringify(demo.rowSlots(3, 3)), JSON.stringify([0, 1, 2]));
});

test("a ring lights ticks in proportion to progress", () => {
  assert.equal(demo.litTicks(0, 28), 0);
  assert.equal(demo.litTicks(0.5, 28), 14);
  assert.equal(demo.litTicks(2, 28), 28);
});

test("people finish calibrating one after another, all by the end", () => {
  const early = [0, 1, 2, 3].map((i) => demo.staggeredProgress(0.4, i));
  assert.ok(early[0] > early[1] && early[1] > early[2] && early[2] > early[3]);
  for (const i of [0, 1, 2, 3]) assert.equal(demo.staggeredProgress(1, i), 1);
});

test("the top match is the highest score, and the first on a tie", () => {
  assert.equal(demo.topIndex([88, 92, 84, 92]), 1);
  assert.equal(demo.topIndex([70]), 0);
});

const track = [[0, 3], [0.2, 3], [0.5, 0], [1, 0]];

test("a keyframe track holds before, between holds and after, and eases between values", () => {
  assert.equal(demo.keyframeValue(track, -1), 3);
  assert.equal(demo.keyframeValue(track, 0.1), 3);
  assert.equal(demo.keyframeValue(track, 2), 0);
  const mid = demo.keyframeValue(track, 0.35);
  assert.ok(mid > 0 && mid < 3);
  assert.ok(Math.abs(mid - 1.5) < 1e-9);
});

test("sampled ranges never go backwards and end on the track's end", () => {
  const { inputRange, outputRange } = demo.keyframeRanges(track);
  for (let i = 1; i < inputRange.length; i += 1) assert.ok(inputRange[i] >= inputRange[i - 1]);
  assert.equal(inputRange.length, outputRange.length);
  assert.equal(outputRange[0], 3);
  assert.equal(outputRange[outputRange.length - 1], 0);
});

test("the pop-in curve overshoots then lands on 1", () => {
  assert.ok(demo.easeOutBack(0.6) > 1);
  assert.ok(Math.abs(demo.easeOutBack(1) - 1) < 1e-9);
  assert.ok(Math.abs(demo.easeOutBack(0)) < 1e-9);
});

const catalog = [
  { id: 1, genres: ["Action", "Adventure"], members: 900 },
  { id: 2, genres: ["Action"], members: 800 },
  { id: 3, genres: ["Comedy", "Romance"], members: 700 },
  { id: 4, genres: ["Drama"], members: 650 },
  { id: 5, genres: ["Action"], members: 600 },
  { id: 6, genres: ["Fantasy"], members: 500 },
  { id: 7, genres: ["Sci-Fi"], members: 400 },
  { id: 8, genres: ["Comedy"], members: 300 },
  { id: 9, genres: ["Sports"], members: 200 },
  { id: 10, genres: ["Kids"], members: 100 },
];
const ids = (list) => JSON.stringify(list.map((show) => show.id));

test("the picker takes turns across genres, most popular first, instead of stacking one genre", () => {
  const first = demo.pickOnboardingShows(catalog, 6).map((show) => show.id);
  assert.equal(JSON.stringify(first), JSON.stringify([1, 3, 4, 6, 7, 9]));
  const more = demo.pickOnboardingShows(catalog, 7).map((show) => show.id);
  assert.equal(more[6], 2);
});

test("within a genre the more popular show comes first", () => {
  const picks = demo.pickOnboardingShows(catalog, 10).map((show) => show.id);
  assert.ok(picks.indexOf(1) < picks.indexOf(2) && picks.indexOf(2) < picks.indexOf(5));
});

test("the picker never repeats a show and fills up with the rest by popularity", () => {
  const picks = demo.pickOnboardingShows(catalog, 10);
  assert.equal(new Set(picks.map((show) => show.id)).size, 10);
  assert.equal(picks[picks.length - 1].id, 10);
});

test("the picker copes with missing members, few shows and none", () => {
  assert.equal(ids(demo.pickOnboardingShows([{ id: 1, genres: ["Action"] }, { id: 2, genres: ["Comedy"] }], 24)), JSON.stringify([1, 2]));
  assert.equal(demo.pickOnboardingShows([], 24).length, 0);
});

test("going back from the sign-up reopens the last rating with its score", () => {
  const out = demo.reopenLastRating({ 1: 9, 2: 7.5, 3: 8 }, [1, 2, 3], 3);
  assert.equal(out.id, 3);
  assert.equal(out.score, 8);
  assert.equal(Object.keys(out.ratings).join(), "1,2");
});

test("with no saved last rating it reopens the last pick", () => {
  const out = demo.reopenLastRating({ 1: 9, 2: 7.5 }, [1, 2], null);
  assert.equal(out.id, 2);
  assert.equal(out.score, 7.5);
});

test("nothing is reopened while a pick is still unrated, or when nothing was picked", () => {
  assert.equal(demo.reopenLastRating({ 1: 9 }, [1, 2], 1), null);
  assert.equal(demo.reopenLastRating({}, [], null), null);
});

test("reopening leaves the ratings it was given untouched", () => {
  const ratings = { 1: 9, 2: 8 };
  demo.reopenLastRating(ratings, [1, 2], 2);
  assert.equal(Object.keys(ratings).join(), "1,2");
});
