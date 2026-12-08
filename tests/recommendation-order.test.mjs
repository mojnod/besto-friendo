import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/recommendation-order.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const sandbox = { exports: {}, Set };
vm.runInNewContext(source, sandbox);
const { mergeKeepingOrder, paintSaved, receiveFresh } = sandbox.exports;
const pick = (id) => ({ anime: { id } });
const ids = (list) => [...list].map((item) => item.anime.id);

test("cards on screen keep their order and new picks follow", () => {
  assert.deepEqual(ids(mergeKeepingOrder([pick(3), pick(1), pick(2)], [pick(1), pick(9), pick(2), pick(3), pick(8)])), [3, 1, 2, 9, 8]);
});

test("fresh format metadata replaces cached metadata without moving the visible picks", () => {
  const cached = [{ anime: { id: 2, title: "Old title" } }, { anime: { id: 1 } }];
  const fresh = [{ anime: { id: 1, type: "TV" } }, { anime: { id: 2, title: "New title", type: "Movie" } }, pick(3)];
  const rows = receiveFresh(cached, fresh, new Set());
  assert.deepEqual(ids(rows), [2, 1, 3]);
  assert.equal(rows[0].anime.type, "Movie");
  assert.equal(rows[0].anime.title, "New title");
  assert.equal(cached[0].anime.type, undefined, "the cached snapshot itself is not mutated");
});

test("an empty rail takes the list as it comes", () => {
  assert.deepEqual(ids(mergeKeepingOrder([], [pick(5), pick(4)])), [5, 4]);
});

test("a re-ranked list does not move the card that was next, nor drop one the new ranking pushed down", () => {
  // Before rating: 10, 11, 12, 13 are queued. His rating re-ranks the server's list: 12 first, 10 and 11 far down, 11 gone.
  const queued = [pick(10), pick(11), pick(12), pick(13)];
  const reranked = [pick(12), pick(20), pick(21), pick(10), pick(22)];
  assert.deepEqual(ids(receiveFresh(queued, reranked, new Set())), [10, 11, 12, 13, 20, 21, 22]);
});

test("a pick the member dealt with is gone from both, wherever it came from", () => {
  const out = receiveFresh([pick(1), pick(2), pick(3)], [pick(2), pick(4)], new Set([2]));
  assert.deepEqual(ids(out), [1, 3, 4]);
});

test("a saved list paints only an empty rail, and never a pick already dealt with", () => {
  assert.deepEqual(ids(paintSaved([], [pick(1), pick(2), pick(3)], new Set([2]))), [1, 3]);
  assert.deepEqual(ids(paintSaved([pick(7), pick(8)], [pick(1), pick(2)], new Set())), [7, 8]);
});

test("a re-ranked fresh list on a repeat visit changes nothing already visible", () => {
  const visible = [pick(1), pick(2), pick(3)];
  let rail = receiveFresh([], visible, new Set());
  rail = paintSaved(rail, [pick(3), pick(2), pick(1)], new Set());
  rail = receiveFresh(rail, [pick(3), pick(1), pick(2), pick(4)], new Set());
  assert.deepEqual(ids(rail), [1, 2, 3, 4]);
});
