import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadModule } from "./helpers/chart-mocks.mjs";

const { sameEntries, keepIfSame, keepIfSameJson } = loadModule("src/data/same-content.ts");

test("maps and sets with the same entries keep the value already shown", () => {
  const ratings = new Map([[1, 8], [2, 9]]);
  assert.equal(keepIfSame(new Map([[2, 9], [1, 8]]))(ratings), ratings, "same entries in another order: no new state");
  const changed = new Map([[1, 8], [2, 7]]);
  assert.equal(keepIfSame(changed)(ratings), changed);
  const seen = new Set(["a", "b"]);
  assert.equal(keepIfSame(new Set(["b", "a"]))(seen), seen);
  assert.equal(sameEntries(new Set(["a"]), new Set(["a", "b"])), false);
});

test("lists read again unchanged keep the array already shown", () => {
  const library = [{ id: 1, watched: 3 }, { id: 2, watched: 0 }];
  assert.equal(keepIfSameJson([{ id: 1, watched: 3 }, { id: 2, watched: 0 }])(library), library);
  const next = [{ id: 1, watched: 4 }, { id: 2, watched: 0 }];
  assert.equal(keepIfSameJson(next)(library), next);
});
