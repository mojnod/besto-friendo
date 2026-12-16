import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function bulk(entries, { failOn = [] } = {}) {
  const saves = [];
  let running = 0;
  let peak = 0;
  const quickLog = {
    getCachedQuickLogEntry: (_user, id) => entries[id] ?? null,
    isEmptyQuickLogEntry: (entry) => entry.score == null && entry.status == null && !entry.favorite && entry.episodes === 0,
    REMOVE_FROM_LIBRARY: { score: null, status: null, favorite: false, episodes: 0 },
    loadQuickLogEntry: async (_user, id) => ({ score: null, status: null, favorite: false, episodes: 0, following: false, ...entries[id] }),
    saveQuickLogEntry: async (_user, id, previous, next, airing, total) => {
      running++; peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      if (failOn.includes(id)) throw new Error("Your library changed on another screen or device.");
      saves.push({ id, previous, next, airing, total });
      return next;
    },
  };
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync("src/data/bulk-library.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { exports, require: (name) => name === "./quick-log" ? quickLog : name === "./release" ? { UNRELEASED_MESSAGE: "not aired" } : {}, Promise, Math, Array, Error, setTimeout });
  return { ...exports, saves, peak: () => peak };
}
const plain = (value) => JSON.parse(JSON.stringify(value));
const empty = { score: null, status: null, favorite: false, episodes: 0, following: false };
const anime = (id, extra = {}) => ({ id, title: `Show ${id}`, episodes: 12, airing: false, ...extra });

test("each change sets one thing, and a title that already has it is left alone", () => {
  const { bulkNext } = bulk({});
  assert.equal(bulkNext({ ...empty, status: "completed" }, { kind: "watched" }), null);
  assert.deepEqual(plain(bulkNext({ ...empty, status: "watching", score: 7 }, { kind: "watched" })), { ...empty, status: "completed", score: 7 });
  assert.deepEqual(plain(bulkNext({ ...empty, status: "completed", score: 7, favorite: true, episodes: 12 }, { kind: "remove" })), empty, "remove clears everything, which deletes the row");
  assert.equal(bulkNext(empty, { kind: "remove" }), null, "nothing left to remove");
  assert.equal(plain(bulkNext(empty, { kind: "like" })).favorite, true);
  assert.equal(bulkNext({ ...empty, score: 8 }, { kind: "rate", score: 8 }), null);
  assert.deepEqual(plain(bulkNext({ ...empty, status: "completed", score: 6 }, { kind: "rate", score: 8.5 })), { ...empty, status: "completed", score: 8.5 });
});

test("the notice says what happened", () => {
  const { bulkLabel } = bulk({});
  assert.equal(bulkLabel({ kind: "watched" }, 12), "Marked 12 titles as watched");
  assert.equal(bulkLabel({ kind: "remove" }, 1), "Removed 1 title from your library");
  assert.equal(bulkLabel({ kind: "like" }, 3), "Liked 3 titles");
  assert.equal(bulkLabel({ kind: "rate", score: 8.5 }, 4), "Rated 4 titles 8.5");
  assert.equal(bulkLabel({ kind: "rate", score: 8 }, 4), "Rated 4 titles 8");
});

test("titles save a few at a time from their own entry; done ones are skipped, unaired and refused ones reported", async () => {
  const m = bulk({ 2: { ...empty, status: "completed" }, 3: { ...empty, status: "watching", episodes: 4 } }, { failOn: [6] });
  const progress = [];
  const titles = [anime(1), anime(2), anime(3), anime(4, { unreleased: true }), anime(5, { airing: true, episodes: 0 }), anime(6), anime(7), anime(8)];
  const result = await m.applyBulkChange("me", titles, { kind: "watched" }, (done) => progress.push(done));
  assert.equal(result.saved, 5, "1, 3, 5, 7 and 8");
  assert.equal(result.skipped, 1, "2 was already watched");
  assert.deepEqual(plain(result.failed.map((item) => [item.anime.id, item.message])), [[4, "not aired"], [6, "Your library changed on another screen or device."]]);
  assert.deepEqual(progress, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(m.peak() <= 10, "never more than one batched write (ten saves) at once");
  const three = m.saves.find((save) => save.id === 3);
  assert.deepEqual(plain(three.previous), { ...empty, status: "watching", episodes: 4 }, "saved from its own current entry");
  assert.equal(three.total, 12, "the episode count goes along, so completing fills progress");
});

test("an unaired title can be removed", async () => {
  const m = bulk({ 9: { ...empty, status: "plan" } });
  const result = await m.applyBulkChange("me", [anime(9, { unreleased: true })], { kind: "remove" });
  assert.equal(result.saved, 1);
  assert.equal(result.failed.length, 0);
});
