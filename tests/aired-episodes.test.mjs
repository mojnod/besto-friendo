import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/aired-episodes.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function load(client = null, clock = Date) {
  const box = { exports: {}, Map, Set, Date: clock, Number, Promise, String, require: () => ({ db: client }) };
  vm.runInNewContext(source, box);
  return box.exports;
}
const { notYetAired, episodeNotOut } = load();

const NOW = Date.parse("2026-10-14T12:00:00Z");
const tomorrow = "2026-10-15T12:00:00Z";
const yesterday = "2026-10-13T12:00:00Z";

test("at the latest aired episode with the next one still ahead is held back", () => {
  assert.equal(notYetAired(2, { aired: 2, nextAt: tomorrow, source: "anilist" }, NOW), true);
  assert.equal(notYetAired(3, { aired: 2, nextAt: tomorrow, source: "anilist" }, NOW), true, "already past it");
});

test("behind the latest aired episode is fine", () => {
  assert.equal(notYetAired(1, { aired: 2, nextAt: tomorrow, source: "anilist" }, NOW), false);
});

test("a schedule that does not say, or that is late, never holds anyone back", () => {
  assert.equal(notYetAired(2, undefined, NOW), false, "no schedule row");
  assert.equal(notYetAired(2, { aired: null, nextAt: tomorrow, source: null }, NOW), false, "no aired count");
  assert.equal(notYetAired(2, { aired: 2, nextAt: null, source: null }, NOW), false, "no next time, a finished show");
  assert.equal(notYetAired(2, { aired: 2, nextAt: yesterday, source: "anilist" }, NOW), false, "the next episode's time has passed");
  assert.equal(notYetAired(2, { aired: 2, nextAt: "not a date", source: null }, NOW), false);
});

test("an episode number past the latest aired one is not out, whichever way it was reached", () => {
  const info = { aired: 2, nextAt: tomorrow, source: "anilist" };
  assert.equal(episodeNotOut(3, info, NOW), true);
  assert.equal(episodeNotOut(5, info, NOW), true);
  assert.equal(episodeNotOut(2, info, NOW), false);
  assert.equal(episodeNotOut(3, { ...info, nextAt: yesterday }, NOW), false);
});
