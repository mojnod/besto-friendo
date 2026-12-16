import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const output = ts.transpileModule(fs.readFileSync("src/data/profile-stats.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(output, { exports });
const { summarize, calendarWeeks, ratingBands, activityStreaks } = exports;
test("empty library has no misleading average or nonzero status", () => {
  const stats = summarize([]);
  assert.equal(stats.average, null);
  assert.equal(stats.total, 0);
  assert.equal(stats.statuses.reduce((sum, s) => sum + s.count, 0), 0);
});
test("status totals and fractional score buckets conserve library entries", () => {
  const stats = summarize([
    { watched: 8, score: null, status: "watching" },
    { watched: 12, score: 8.5, status: "completed" },
    { watched: 0, score: 1, status: "planned" },
    { watched: 2, score: 10, status: "dropped" },
    { watched: 3, score: 7, status: "on_hold" },
  ]);
  assert.equal(stats.total, 5);
  assert.equal(stats.episodes, 25);
  assert.equal(stats.rated, 4);
  assert.equal(stats.average, 6.625);
  assert.ok(stats.statuses.every((s) => s.count === 1));
  // Buckets are quarter steps from 1 to 10.
  assert.equal(stats.ratings.length, 37);
  assert.equal(stats.ratings.find((s) => s.score === 8.5).count, 1);
  assert.equal(stats.ratings.reduce((sum, s) => sum + s.count, 0), 4);
});

test("quarter-point ratings keep their own counts and watch-status stacks", () => {
  const scores = Array.from({ length: 37 }, (_, index) => 1 + index / 4);
  const library = scores.map((score, index) => ({ score, status: index % 2 ? "completed" : null, watched: 1 }));
  library.push({ score: 8.25, status: "watching", watched: 1 });
  const stats = summarize(library);
  assert.equal(stats.rated, 38);
  assert.equal(stats.ratings.reduce((sum, bucket) => sum + bucket.count, 0), 38);
  for (const bucket of stats.ratings) {
    assert.equal(bucket.count, bucket.score === 8.25 ? 2 : 1);
    assert.equal(bucket.statuses.reduce((sum, status) => sum + status.count, 0), bucket.count);
  }
  assert.equal(stats.ratings.find((bucket) => bucket.score === 8.25).statuses.find((status) => status.key === "watching").count, 1);
  assert.equal(stats.ratings.find((bucket) => bucket.score === 8.75).count, 1);
});
test("summarize can count by a rating system's steps, snapping each rating first", () => {
  const tenths = Array.from({ length: 91 }, (_, index) => Number((1 + index / 10).toFixed(1)));
  const snap = (score) => Math.round(score * 10) / 10;
  const stats = summarize([
    { score: 8.75, status: "completed", watched: 1 },
    { score: 8.8, status: "watching", watched: 1 },
    { score: 8.3, status: null, watched: 1 },
  ], tenths, snap);
  assert.equal(stats.ratings.length, 91);
  const bar = stats.ratings.find((bucket) => bucket.score === 8.8);
  assert.equal(bar.count, 2);
  assert.equal(bar.statuses.find((status) => status.key === "watching").count, 1);
  assert.equal(stats.ratings.find((bucket) => bucket.score === 8.3).count, 1);
  assert.equal(stats.ratings.reduce((sum, bucket) => sum + bucket.count, 0), 3);
});
test("heat map uses 52 Monday-first weeks, including leap day and blank future cells", () => {
  const today = new Date(2024, 1, 29, 16);
  const weeks = calendarWeeks([{ key: "2024-02-29", points: 2 }, { key: "2024-03-01", points: 5 }], today);
  assert.equal(weeks.length, 52);
  assert.ok(weeks.every((w) => w.length === 7));
  assert.equal(weeks[51][0].key, "2024-02-26");
  assert.equal(weeks[51][3].count, 2);
  assert.equal(weeks[51][3].future, false);
  assert.equal(weeks[51][4].future, true);
  assert.equal(new Set(weeks.flat().map((d) => d.key)).size, 364);
});
test("titles with no score are not counted as rated 5 or less", () => {
  const library = [{ score: null }, { score: null }, { score: null }, { score: 9 }, { score: 8 }, { score: 7 }];
  assert.deepEqual(JSON.parse(JSON.stringify(ratingBands(library))), { atLeast8: 2, atMost5: 0 });
});
test("the bands include their edges and count every rated title once", () => {
  const library = [{ score: 5 }, { score: 5.5 }, { score: 1 }, { score: 8 }, { score: 7.5 }, { score: 10 }];
  assert.deepEqual(JSON.parse(JSON.stringify(ratingBands(library))), { atLeast8: 2, atMost5: 2 });
});
test("an empty library has empty bands", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(ratingBands([]))), { atLeast8: 0, atMost5: 0 });
});
test("activity streaks count active days, the longest run, and the run up to today or yesterday", () => {
  const day = (key, count) => ({ key, count });
  const days = [day("2026-12-08", 2), day("2026-12-09", 1), day("2026-12-10", 5), day("2026-12-11", 0), day("2026-12-12", 1), day("2026-12-13", 3)];
  assert.deepEqual({ ...activityStreaks(days, "2026-12-13") }, { active: 5, current: 2, best: 3 });
  // Nothing yet today does not break yesterday's streak.
  assert.deepEqual({ ...activityStreaks([...days, day("2026-12-14", 0)], "2026-12-14") }, { active: 5, current: 2, best: 3 });
  // A day missed before today does.
  assert.equal(activityStreaks([...days, day("2026-12-14", 0), day("2026-12-15", 0)], "2026-12-15").current, 0);
  assert.deepEqual({ ...activityStreaks([], "2026-12-15") }, { active: 0, current: 0, best: 0 });
});
