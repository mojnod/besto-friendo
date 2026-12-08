import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/chart-meta.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const meta = {};
vm.runInNewContext(source, { exports: meta });

test("a poster card puts the year and the first two genres on one line", () => {
  assert.equal(meta.cardMetaLine({ year: 2026, genres: ["Drama", "Fantasy", "Romance"] }, true), "2026 · Drama · Fantasy");
});

test("an airing show says so after the year", () => {
  assert.equal(meta.cardMetaLine({ year: 2026, airing: true, genres: ["Action"] }, true), "2026 · Airing · Action");
});

test("a part that is missing leaves no stray separator", () => {
  assert.equal(meta.cardMetaLine({ genres: ["Drama", "Fantasy"] }, true), "Drama · Fantasy");
  assert.equal(meta.cardMetaLine({ year: 2011 }, true), "2011");
  assert.equal(meta.cardMetaLine({ year: 2011, genres: [] }, true), "2011");
  assert.equal(meta.cardMetaLine({}, true), "");
});

test("a page that already names the season leaves the year out", () => {
  assert.equal(meta.cardMetaLine({ year: 2026, genres: ["Drama"] }, false), "Drama");
  assert.equal(meta.cardMetaLine({ year: 2026, airing: true, genres: ["Drama"] }, false), "Airing · Drama");
});

test("the genre count can be changed, and defaults to two on a card", () => {
  assert.equal(meta.cardMetaLine({ genres: ["A", "B", "C", "D"] }, true, 3), "A · B · C");
  assert.equal(meta.genreLine(["A", "B", "C", "D"]), "A · B · C");
});
