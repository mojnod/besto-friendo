import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const exports = {};
const layout = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/data/library-layout.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: layout });
const source = ts.transpileModule(fs.readFileSync("src/data/library-sections.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const words = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/data/media-words.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: words });
vm.runInNewContext(source, { exports, Set, require: (name) => name === "./media-words" ? words : layout });
const anime = (id, over = {}) => ({ id, status: "planned", episodes: 12, watched: 0, score: null, ...over });
test("recent episodes sort only the Watching section; missing and future dates retain their input order", () => {
  const items = [anime(4), anime(3), ...[5, 2, 1, 8, 7].map((id) => anime(id, { status: "watching" }))];
  const dates = { 2: "2026-10-01", 1: "2026-10-08", 8: "2999-01-01", 7: "invalid" };
  const lookups = [];
  const sections = exports.groupLibrarySections(items, new Set(), 3, (id) => { lookups.push(id); return dates[id]; });
  assert.deepEqual(Array.from(sections[0].data.flatMap((row) => row.anime), ({ id }) => id), [1, 2, 5, 8, 7]);
  assert.deepEqual(Array.from(sections[1].data.flatMap((row) => row.anime), ({ id }) => id), [4, 3]);
  assert.deepEqual(lookups, [5, 2, 1, 8, 7], "release dates are looked up once per tracker row");
});
test("grouped poster rows preserve all 5000 titles, section order and stable IDs", () => {
  const items = Array.from({ length: 5000 }, (_, id) => anime(id));
  const sections = exports.groupLibrarySections(items);
  assert.equal(sections[0].title, "Plan to Watch");
  assert.equal(sections[0].count, 5000);
  assert.equal(sections[0].data.length, Math.ceil(5000 / 4));
  assert.equal(sections[0].data[0].key, "Plan to Watch:0:1:2:3");
  assert.deepEqual(Array.from(sections[0].data.flatMap((row) => row.anime), (row) => row.id), items.map((row) => row.id));
});
test("unrated watched titles have their own section while other statuses retain their order", () => {
  const sections = exports.groupLibrarySections([
    anime(6, { status: null, score: 8 }), anime(5, { status: "dropped", watched: 2, score: 4 }),
    anime(4, { status: "on_hold", watched: 3, score: 7 }), anime(3, { status: "completed", watched: 12, score: 9 }),
    anime(7, { status: "completed", watched: 12 }), anime(2, { score: 8 }), anime(1, { status: "watching", watched: 2 }),
  ]);
  assert.deepEqual(Array.from(sections, (section) => section.title), ["Watching", "Watched · not rated", "Plan to Watch", "Completed", "On hold", "Dropped", "No watch status"]);
  assert.deepEqual(Array.from(sections, (section) => section.count), [1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(Array.from(sections.find((section) => section.title === "Watched · not rated").quickRateIds), [7]);
  assert.equal(sections[0].data[0].tracker, true);
  assert.ok(sections.slice(1).every((section) => section.data.every((row) => !row.tracker)));
});
test("confirmed final episode stays in its tracker slot until acknowledgement feedback ends", () => {
  const completed = anime(1, { status: "completed", watched: 12 });
  assert.equal(exports.groupLibrarySections([completed], new Set([1]))[0].title, "Watching");
  assert.equal(exports.groupLibrarySections([completed])[0].title, "Watched · not rated");
});

test("cleared, planned, paused and dropped titles do not go into Watched · not rated", () => {
  const sections = exports.groupLibrarySections([
    anime(1, { status: null, watched: 12 }), anime(2, { watched: 12 }),
    anime(3, { status: "completed", watched: 0 }),
    anime(4, { status: "on_hold", watched: 3 }), anime(5, { status: "dropped", watched: 2 }),
  ]);
  const pending = sections.find((section) => section.title === "Watched · not rated");
  assert.equal(pending.count, 1);
  assert.deepEqual(Array.from(pending.quickRateIds), [3]);
  assert.deepEqual(Array.from(sections.find((section) => section.title === "On hold").data[0].anime, (item) => item.id), [4]);
  assert.deepEqual(Array.from(sections.find((section) => section.title === "Dropped").data[0].anime, (item) => item.id), [5]);
  assert.deepEqual(Array.from(sections.find((section) => section.title === "Plan to Watch").data[0].anime, (item) => item.id), [2]);
  assert.deepEqual(Array.from(sections.find((section) => section.title === "No watch status").data[0].anime, (item) => item.id), [1]);
  const hidden = exports.groupLibrarySections([anime(3, { status: "completed", watched: 12 })], new Set(), undefined, undefined, "anime", false);
  assert.deepEqual(Array.from(hidden, (section) => section.title), ["Completed"]);
});

test("On hold contains every paused title whether rated, unrated, started or not started", () => {
  const paused = [
    anime(1, { status: "on_hold", watched: 3 }),
    anime(2, { status: "on_hold", watched: 3, score: 7 }),
    anime(3, { status: "on_hold", watched: 0 }),
    anime(4, { status: "on_hold", watched: 12 }),
  ];
  for (const columns of [2, 3, 4, 5]) {
    const sections = exports.groupLibrarySections(paused, new Set(), columns);
    assert.equal(sections.length, 1);
    assert.equal(sections[0].title, "On hold");
    assert.equal(sections[0].count, 4);
    assert.deepEqual(Array.from(sections[0].data.flatMap(row => row.anime), item => item.id), [1, 2, 3, 4]);
    assert.equal(sections[0].quickRateIds, undefined);
  }
});

test("every grid density preserves all titles while watching remains one-tap tracker rows", () => {
  const items = [anime(9000, { status: "watching" }), ...Array.from({ length: 5000 }, (_, id) => anime(id))];
  for (const columns of [2, 3, 4, 5, 8, 11]) {
    const [watching, planned] = exports.groupLibrarySections(items, new Set(), columns);
    assert.equal(watching.data[0].anime.length, 1);
    assert.equal(planned.data.length, Math.ceil(5000 / columns));
    assert.ok(planned.data.every((row) => row.anime.length <= columns));
    assert.deepEqual(Array.from(planned.data.flatMap((row) => row.anime), (item) => item.id), items.slice(1).map((item) => item.id));
  }
});

test("rendered rows support unfolded widths and guard against invalid counts", () => {
  const items = Array.from({ length: 12 }, (_, id) => anime(id));
  for (const [input, expected] of [[0, 2], [12, 12], [Infinity, 4], [NaN, 4], [2.8, 3]]) {
    assert.equal(exports.groupLibrarySections(items, new Set(), input)[0].data[0].anime.length, expected);
  }
});

test("hiding unreleased plans leaves only titles that are out in Plan to Watch, and nothing else changes", () => {
  const items = [
    { id: 1, title: "Out", status: "planned", score: null, watched: 0 },
    { id: 2, title: "Not out", status: "planned", score: null, watched: 0, unreleased: true },
    { id: 3, title: "Watching not out", status: "watching", score: null, watched: 0, unreleased: true },
  ];
  const shown = exports.groupLibrarySections(items, new Set(), 3, undefined, "anime", true, false);
  const hidden = exports.groupLibrarySections(items, new Set(), 3, undefined, "anime", true, true);
  const planned = (sections) => sections.find((section) => section.title === "Plan to Watch");
  assert.equal(planned(shown).count, 2);
  assert.equal(planned(hidden).count, 1);
  assert.deepEqual([...planned(hidden).data.flatMap((row) => row.anime.map((anime) => anime.id))], [1]);
  assert.equal(hidden.reduce((sum, section) => sum + section.count, 0), 2);
});
