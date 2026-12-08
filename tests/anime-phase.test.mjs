import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/anime-phase.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(source, { exports, Date, Number });
const { phaseOf, isAiring, isUnreleased, isPremiering } = exports;
const now = Date.parse("2026-10-04T12:00:00Z");
const DAY = 86_400_000;

test("the database's phase is the answer whenever the row carries it", () => {
  assert.equal(phaseOf({ phase: "airing", status: "Finished Airing" }, now), "airing", "phase beats MAL's status");
  assert.equal(phaseOf({ phase: "finished", status: "Currently Airing" }, now), "finished", "a stale Currently Airing does not win");
  assert.equal(phaseOf({ phase: "upcoming" }, now), "upcoming");
  assert.equal(phaseOf({ phase: null, status: "Currently Airing" }, now), null, "null is a real answer, not missing data");
  assert.equal(phaseOf({ phase: "something new" }, now), null);
  assert.equal(isAiring({ phase: "finished", airing: true }), false);
});

test("a row without phase (the catalog API before it sends the column) falls back to MAL's status", () => {
  assert.equal(phaseOf({ status: "Currently Airing" }, now), "airing");
  assert.equal(phaseOf({ status: null, airing: true }, now), "airing");
  assert.equal(phaseOf({ status: "Not yet aired" }, now), "upcoming");
  assert.equal(phaseOf({ status: "Finished Airing" }, now), "finished");
  assert.equal(phaseOf({ status: null, start_date: "2027-01-01" }, now), "upcoming");
  assert.equal(phaseOf({ status: null, start_date: "2020-01-01" }, now), null);
  assert.equal(phaseOf(null, now), null);
});

test("unreleased: an upcoming show, or a movie (no phase) that has not come out", () => {
  assert.equal(isUnreleased({ phase: "upcoming" }, now), true);
  assert.equal(isUnreleased({ phase: "airing" }, now), false);
  assert.equal(isUnreleased({ phase: "finished", start_date: "2030-01-01" }, now), false, "a phase wins over a date");
  assert.equal(isUnreleased({ phase: null, status: "Not yet aired" }, now), true, "an announced movie");
  assert.equal(isUnreleased({ phase: null, status: "Finished Airing", start_date: "2027-03-01" }, now), true, "a movie with a future release date");
  assert.equal(isUnreleased({ phase: null, status: "Finished Airing", start_date: "2024-03-01" }, now), false, "a released movie");
  // Without phase, the old rules: a status wins over a date.
  assert.equal(isUnreleased({ status: "Not yet aired" }, now), true);
  assert.equal(isUnreleased({ status: "Currently Airing", start_date: "2030-01-01" }, now), false);
  assert.equal(isUnreleased({ status: null, start_date: "2027-01-01" }, now), true);
  assert.equal(isUnreleased({ status: null, start_date: null }, now), false);
});

test("premiering: upcoming and starting within 14 days", () => {
  const inDays = (days) => new Date(now + days * DAY).toISOString();
  assert.equal(isPremiering({ phase: "upcoming", start_date: inDays(3) }, now), true);
  assert.equal(isPremiering({ phase: "upcoming", start_date: inDays(14) }, now), true);
  assert.equal(isPremiering({ phase: "upcoming", start_date: inDays(20) }, now), false);
  assert.equal(isPremiering({ phase: "upcoming", start_date: null }, now), false);
  assert.equal(isPremiering({ phase: "airing", start_date: inDays(-1) }, now), false);
});
