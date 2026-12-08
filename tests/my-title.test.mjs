import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/my-title.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(source, { exports, Map, WeakMap, String, Number });
const { statusTag, statusTagColor, formatMyScore, myTitles, myLogSummary } = exports;

const anime = (id, status, score) => ({ id, status, score });
const entry = (changes) => ({ score: null, status: null, favorite: false, episodes: 0, following: false, ...changes });

test("each status has a poster word and the website's colour for it", () => {
  assert.equal(statusTag("completed"), "Completed");
  assert.equal(statusTag("on_hold"), "On hold");
  assert.equal(statusTag("planned"), "Planned");
  assert.equal(statusTag(null), null);
  assert.equal(statusTag("watching"), "Watching");
  assert.equal(statusTag("watching", "manga"), "Reading", "manga is read, not watched");
  assert.equal(statusTag("completed", "manga"), "Completed");
  assert.equal(statusTagColor("watching"), "#7DB3FF");
  assert.equal(statusTagColor("completed"), "#FFCA4B");
  assert.equal(statusTagColor(null), null);
});

test("ratings read the way the rating chart writes them", () => {
  assert.equal(formatMyScore(8.75), "8.75");
  assert.equal(formatMyScore(8.5), "8.5");
  assert.equal(formatMyScore(8), "8");
});

test("the index holds titles with a status or a rating, and is reused for the same library", () => {
  const library = [anime(1, "completed", 9), anime(2, null, 7.5), anime(3, "planned", null), anime(4, null, null)];
  const index = myTitles(library);
  assert.deepEqual([...index.keys()], [1, 2, 3]);
  assert.deepEqual({ ...index.get(2) }, { status: null, score: 7.5, kind: "anime" });
  assert.equal(myTitles(library), index, "same library, same index");
  assert.notEqual(myTitles([...library]), index, "a new library array gets a new index");
});

test("the title page button says what you did with a title", () => {
  assert.equal(myLogSummary(entry({ status: "completed", score: 8.75 }), 12), "Completed · You rated 8.75");
  assert.equal(myLogSummary(entry({ status: "watching", episodes: 4, score: 8 }), 12), "Watching · Ep 4 of 12 · You rated 8");
  assert.equal(myLogSummary(entry({ status: "watching", episodes: 4 }), 0), "Watching · Ep 4", "a title with no episode count");
  assert.equal(myLogSummary(entry({ status: "plan", episodes: 0 }), 12), "Planned");
  assert.equal(myLogSummary(entry({ status: "paused", episodes: 6, favorite: true }), 24), "On hold · Ep 6 of 24 · Liked");
  assert.equal(myLogSummary(entry({ score: 7.5 }), 12), "You rated 7.5", "a rating with no status");
  assert.equal(myLogSummary(entry({ status: "watching", episodes: 674 }), 0, "manga"), "Reading · Ch 674", "manga counts chapters");
  assert.equal(myLogSummary(entry({ status: "paused", episodes: 6 }), 24, "manga"), "On hold · Ch 6 of 24");
});

test("the button keeps its invitation when nothing is logged", () => {
  assert.equal(myLogSummary(null, 12), null);
  assert.equal(myLogSummary(entry({}), 12), null);
  assert.equal(myLogSummary(entry({ following: true }), 12), null, "following new episodes is not a log");
});
