import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load() {
  const turns = [], exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/data/cache-json.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports, setTimeout: (callback) => turns.push(callback) });
  return { ...exports, turn: async () => { turns.shift()?.(); await Promise.resolve(); }, pending: () => turns.length };
}

test("cache JSON matches array JSON semantics and yields between bounded batches", async () => {
  const s = load();
  const rows = Array.from({ length: 130 }, (_, i) => ({ id: i, text: "quotes\" and\nlines" }));
  rows[5] = undefined;
  const saving = s.encodeCacheRows(rows, 3);
  for (let n = 0; n < 3; n++) { assert.equal(s.pending(), 1); await s.turn(); }
  assert.equal(await saving, JSON.stringify({ v: 3, count: rows.length, rows }));
  assert.equal(s.pending(), 0);
});

test("invalidating a cache stops later serialization batches", async () => {
  const s = load();
  let current = true, serialized = 0;
  const rows = Array.from({ length: 1000 }, () => ({ toJSON() { serialized++; return "row"; } }));
  const saving = s.encodeCacheRows(rows, 1, () => current);
  await s.turn();
  assert.equal(serialized, 64);
  current = false; await s.turn();
  assert.equal(await saving, null);
  assert.equal(serialized, 64);
});
