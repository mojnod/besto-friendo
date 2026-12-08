import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/recent-searches.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(source, { exports, Array });
const { addRecentSearch, removeRecentSearch, parseRecentSearches, RECENT_SEARCHES_MAX } = exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

test("a new search goes to the front", () => {
  assert.deepEqual(plain(addRecentSearch(["frieren"], "Monster")), ["Monster", "frieren"]);
});

test("searching the same words again moves them up instead of repeating them", () => {
  assert.deepEqual(plain(addRecentSearch(["frieren", "Monster", "bleach"], "  monster ")), ["monster", "frieren", "bleach"]);
});

test("a single letter or an empty search is not remembered", () => {
  assert.deepEqual(plain(addRecentSearch(["frieren"], "a")), ["frieren"]);
  assert.deepEqual(plain(addRecentSearch(["frieren"], "   ")), ["frieren"]);
});

test("only the newest few are kept", () => {
  let recent = [];
  for (let index = 0; index < 20; index += 1) recent = addRecentSearch(recent, `search ${index}`);
  assert.equal(recent.length, RECENT_SEARCHES_MAX);
  assert.equal(recent[0], "search 19");
});

test("one search can be removed", () => {
  assert.deepEqual(plain(removeRecentSearch(["frieren", "Monster"], "MONSTER")), ["frieren"]);
});

test("anything unreadable in storage is an empty list", () => {
  assert.deepEqual(plain(parseRecentSearches(null)), []);
  assert.deepEqual(plain(parseRecentSearches({ a: 1 })), []);
  assert.deepEqual(plain(parseRecentSearches(["ok search", 7, "", "x"])), ["ok search"]);
});
