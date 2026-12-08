import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/continue-tracking.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const aired = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/data/aired-episodes.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: aired, require: () => ({ db: null }) });
const sandbox = { exports: {}, require: () => aired };
vm.runInNewContext(source, sandbox);
const { trackingCandidates, continueTracking } = sandbox.exports;
const show = (id, overrides = {}) => ({ id, status: "watching", watched: 2, episodes: 12, airing: true, ...overrides });
const info = (aired, nextAt = "2099-01-01T00:00:00Z") => ({ aired, nextAt, source: "anilist" });
const ids = (rows) => Array.from(rows, (row) => row.id);

test("recent finished-series watches stay ahead of older releases while caught-up shows move down", () => {
  const library = [show(1, { airing: false }), show(2), show(3), show(4), show(5)];
  const schedule = new Map([[2, info(2)], [3, info(2)], [4, info(3)], [5, info(4)]]);
  assert.deepEqual(ids(continueTracking(trackingCandidates(library), schedule).slice(0, 3)), [1, 4, 5]);
  assert.deepEqual(ids(library), [1, 2, 3, 4, 5], "sorting leaves the shared library untouched");
});

test("the last watched show stays first when it too has an unwatched release", () => {
  const library = [show(1), show(2), show(3)];
  const schedule = new Map([[1, info(3)], [2, info(5)], [3, info(4)]]);
  assert.deepEqual(ids(continueTracking(library, schedule)), [1, 2, 3]);
});

test("catching up moves a show behind the remaining unwatched releases", () => {
  const schedule = new Map([[1, info(3)], [2, info(4)]]);
  assert.deepEqual(ids(continueTracking([show(1), show(2)], schedule)), [1, 2]);
  assert.deepEqual(ids(continueTracking([show(1, { watched: 3 }), show(2)], schedule)), [2, 1]);
});

test("unknown schedules keep recency and only confirmed future episodes move a show down", () => {
  const library = [show(1), show(2), show(3), show(4), show(5), show(6), show(7, { airing: false })];
  const schedule = new Map([[2, info(null)], [3, info(Number.NaN)], [4, info(2)], [5, info(1)], [6, info(3, null)], [7, info(12)]]);
  assert.deepEqual(ids(continueTracking(library, schedule)), [1, 2, 3, 6, 7, 4, 5]);
});

test("an older release does not jump ahead of recent watches with unknown schedules", () => {
  const library = [show(1), show(2), show(3)];
  assert.deepEqual(ids(continueTracking(library, new Map())), [1, 2, 3]);
  assert.deepEqual(ids(continueTracking(library, new Map([[3, info(3)]]))), [1, 2, 3]);
});

test("the most recent watch leads again once its next episode's scheduled time arrives", () => {
  const release = Date.parse("2026-10-23T12:00:00Z");
  const library = [show(1), show(2)];
  const schedule = new Map([[1, info(2, new Date(release).toISOString())], [2, info(4)]]);
  assert.deepEqual(ids(continueTracking(library, schedule, release - 1)), [2, 1]);
  assert.deepEqual(ids(continueTracking(library, schedule, release)), [1, 2]);
});

test("stale or missing next-air dates cannot hold a recent watch below older titles", () => {
  const now = Date.parse("2026-10-23T12:00:00Z");
  for (const nextAt of [null, "not a date", "2026-10-22T12:00:00Z"]) {
    const library = [show(1), show(2)];
    const schedule = new Map([[1, info(2, nextAt)], [2, info(4)]]);
    assert.deepEqual(ids(continueTracking(library, schedule, now)), [1, 2]);
  }
});

test("both ready and waiting groups preserve watch recency without changing their inputs", () => {
  const library = [show(1), show(2, { airing: false }), show(3), show(4)];
  const schedule = new Map([[1, info(2)], [2, info(2)], [3, info(4)], [4, info(2)]]);
  assert.deepEqual(ids(continueTracking(library, schedule)), [2, 3, 1, 4]);
  assert.deepEqual(ids(library), [1, 2, 3, 4]);
});

test("only unfinished watching titles are candidates, including shows with unknown totals", () => {
  const library = [show(1, { status: "completed" }), show(2, { status: "planned" }), show(3, { status: "on_hold" }), show(4, { status: "dropped" }), show(5, { watched: 12 }), show(6, { episodes: 0, watched: 1180 }), show(7)];
  assert.deepEqual(ids(trackingCandidates(library)), [6, 7]);
});
