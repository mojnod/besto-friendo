import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

class AniListError extends Error {
  constructor(message, status) { super(message); this.status = status; this.partialData = null; }
}

/** library.ts with a fake AniList: `answer(query, variables)` returns the data or throws. */
function library(answer) {
  const calls = [];
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync("src/data/anilist/library.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, {
    exports,
    require(name) {
      if (name === "./client") return {
        AniListError,
        gql: async () => ({}),
        mutate: async (query, variables) => { calls.push({ query, variables }); return answer(query, variables, calls.length); },
      };
      if (name === "../score-format") return { scoreToRaw: (score) => score == null ? 0 : Math.round(score * 10) };
      if (name === "./media") return { MEDIA_TASTE: "id" };
      return {};
    },
    setTimeout, clearTimeout, Promise, Object, Math, Number, String, Array, Set, Map, Error,
  });
  return { ...exports, calls };
}

const plain = (value) => JSON.parse(JSON.stringify(value));
/** Answers every alias of a batched mutation (and a lone save) as saved. */
const allSaved = (query, variables) => {
  if (!/w\d+:/.test(query)) return variables.id != null ? { DeleteMediaListEntry: { deleted: true } } : { SaveMediaListEntry: { id: 1, mediaId: variables.mediaId } };
  return Object.fromEntries([...query.matchAll(/(w\d+): (Save|Delete)/g)].map(([, alias, kind]) => [alias,
    kind === "Save" ? { id: 1, mediaId: variables[`${alias}_mediaId`] } : { deleted: true }]));
};

test("saves that arrive together go to AniList as one aliased mutation of at most ten", async () => {
  const lib = library(allSaved);
  const saves = Array.from({ length: 23 }, (_, index) => lib.saveEntry(100 + index, { status: "COMPLETED", score: 8 }));
  const rows = await Promise.all(saves);
  assert.equal(lib.calls.length, 3, "23 titles: 10 + 10 + 3");
  assert.deepEqual(plain(rows.map((row) => row.mediaId)), Array.from({ length: 23 }, (_, index) => 100 + index), "each save gets its own row back");
  const first = lib.calls[0];
  assert.match(first.query, /^mutation \(\$w0_mediaId: Int, \$w0_status: MediaListStatus, \$w0_scoreRaw: Int, /);
  assert.match(first.query, /w9: SaveMediaListEntry\(mediaId: \$w9_mediaId, status: \$w9_status, scoreRaw: \$w9_scoreRaw\)/);
  assert.equal(first.variables.w3_mediaId, 103);
  assert.equal(first.variables.w3_scoreRaw, 80);
});

test("a lone save is sent as the ordinary mutation, and saves and removals share a batch", async () => {
  const lib = library(allSaved);
  const row = await lib.saveEntry(5, { score: 7 });
  assert.equal(row.mediaId, 5);
  assert.doesNotMatch(lib.calls[0].query, /w0:/);
  await Promise.all([lib.saveEntry(6, { status: "COMPLETED" }), lib.deleteEntry(900)]);
  assert.equal(lib.calls.length, 2);
  assert.match(lib.calls[1].query, /w1: DeleteMediaListEntry\(id: \$w1_id\) \{ deleted \}/);
  assert.match(lib.calls[1].query, /\$w1_id: Int/);
});

test("two changes to the same title never share a mutation, so they land in order", async () => {
  const lib = library(allSaved);
  await Promise.all([lib.saveEntry(1, { score: 6 }), lib.saveEntry(2, { score: 6 }), lib.saveEntry(1, { score: 9 })]);
  assert.equal(lib.calls.length, 2);
  assert.equal(lib.calls[0].variables.w0_mediaId, 1);
  assert.equal(lib.calls[0].variables.w1_mediaId, 2);
  assert.equal(lib.calls[1].variables.scoreRaw, 90, "the second change to title 1 goes after the first");
});

test("an alias AniList rejects is sent again alone; the ones that went through are kept", async () => {
  const lib = library((query, variables) => {
    if (/w\d+:/.test(query)) {
      const error = new AniListError("validation", 400);
      error.partialData = { w0: { id: 1, mediaId: 1 }, w1: null, w2: { id: 3, mediaId: 3 } };
      throw error;
    }
    throw new AniListError("This title cannot be added.", 400);
  });
  const results = await Promise.allSettled([lib.saveEntry(1, { score: 8 }), lib.saveEntry(2, { score: 8 }), lib.saveEntry(3, { score: 8 })]);
  assert.deepEqual(results.map((result) => result.status), ["fulfilled", "rejected", "fulfilled"]);
  assert.equal(results[1].reason.message, "This title cannot be added.", "the rejected title gets its own message");
  assert.equal(lib.calls.length, 2, "only title 2 is sent again");
  assert.equal(lib.calls[1].variables.mediaId, 2);
});

test("a rate-limited or offline batch fails every title at once instead of retrying each", async () => {
  for (const status of [429, 0, 503]) {
    const lib = library(() => { throw new AniListError("busy", status); });
    const results = await Promise.allSettled([lib.saveEntry(1, { score: 8 }), lib.saveEntry(2, { score: 8 })]);
    assert.deepEqual(results.map((result) => result.status), ["rejected", "rejected"]);
    assert.equal(lib.calls.length, 1, `status ${status}: one request, no per-title retries`);
  }
});
