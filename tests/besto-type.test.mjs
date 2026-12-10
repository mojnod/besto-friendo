import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const taxonomy = {};
vm.runInNewContext(compile("src/data/besto-type/taxonomy.ts"), { exports: taxonomy });
const engine = {};
vm.runInNewContext(compile("src/data/besto-type/engine.ts"), { exports: engine, require: () => taxonomy, Math, Map, Set, WeakMap, Date, Number, Object, Array, JSON });

function naiveSimilarity(a, b, recommended = 0) {
  const keysA = new Map();
  const keysB = new Map();
  for (const genre of a.genres ?? []) keysA.set(`g:${genre}`, 0.6);
  for (const genre of b.genres ?? []) keysB.set(`g:${genre}`, 0.6);
  for (const tag of a.tags ?? []) if (!tag.spoiler) keysA.set(`t:${tag.name}`, tag.rank / 100);
  for (const tag of b.tags ?? []) if (!tag.spoiler) keysB.set(`t:${tag.name}`, tag.rank / 100);
  const keys = [...new Set([...keysA.keys(), ...keysB.keys()])];
  let dot = 0, na = 0, nb = 0;
  for (const key of keys) {
    const va = keysA.get(key) ?? 0;
    const vb = keysB.get(key) ?? 0;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const sim = na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
  return Math.min(1, Math.max(0, sim + Math.min(0.3, recommended / 200)));
}

const makeLibrary = (count = 24) => {
  const genres = [["Drama", "Romance"], ["Action", "Fantasy"], ["Mystery", "Psychological"], ["Comedy", "Slice of Life"]];
  const tags = [[{ name: "Found Family", rank: 85 }], [{ name: "Magic", rank: 80 }, { name: "Time Loop", rank: 70, spoiler: true }], [{ name: "Detective", rank: 90 }], [{ name: "Iyashikei", rank: 75 }]];
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    kind: "anime",
    title: `Show ${index + 1}`,
    score: 5 + (index % 5) + 0.5 * (index % 2),
    status: "completed",
    favorite: index % 7 === 0,
    genres: genres[index % genres.length],
    tags: tags[index % tags.length],
    community: 6.8 + (index % 4) * 0.5,
    popularity: 20_000 + index * 3_000,
  }));
};

test("titleSimilarity matches the dense cosine baseline including spoiler filtering and recommendation bonus", () => {
  const a = { id: 1, score: 8, status: "completed", genres: ["Drama", "Romance"], tags: [{ name: "Found Family", rank: 80 }, { name: "Tragedy", rank: 95, spoiler: true }] };
  const b = { id: 2, score: 7, status: "completed", genres: ["Drama"], tags: [{ name: "Found Family", rank: 60 }, { name: "Tragedy", rank: 95, spoiler: false }] };
  const empty = { id: 3, score: null, status: null, genres: [], tags: [] };
  assert.ok(Math.abs(engine.titleSimilarity(a, b) - naiveSimilarity(a, b)) < 1e-12);
  assert.ok(Math.abs(engine.titleSimilarity(a, b, 30) - naiveSimilarity(a, b, 30)) < 1e-12);
  assert.equal(engine.titleSimilarity(a, empty), 0);
  assert.equal(engine.titleSimilarity(a, empty, 50), 0.25);
});

test("predictScore excludes the target from its own training set and rankRecommendations matches per-candidate predictions", () => {
  const lib = makeLibrary(24);
  const targetInLib = lib[0];
  const withoutTarget = lib.filter((t) => t.id !== targetInLib.id);
  assert.deepEqual(plain(engine.predictScore(targetInLib, lib)), plain(engine.predictScore(targetInLib, withoutTarget)));

  const type = engine.computeBestoType(lib);
  const candidates = [
    { title: { id: 500, kind: "anime", score: null, status: null, genres: ["Drama", "Romance"], tags: [{ name: "Found Family", rank: 90 }], community: 8.2, popularity: 120_000 }, sources: [{ id: 1, rating: 12 }] },
    { title: { id: 501, kind: "anime", score: null, status: null, genres: ["Action", "Fantasy"], tags: [{ name: "Magic", rank: 85 }], community: 7.4, popularity: 80_000 }, sources: [] },
    { title: { id: 502, kind: "anime", score: null, status: null, genres: ["Mystery"], tags: [{ name: "Detective", rank: 85 }], community: 7.9, popularity: 45_000 }, sources: [{ id: 3, rating: 5 }] },
  ];
  const ranked = engine.rankRecommendations(candidates, lib, type, 10);
  for (const item of ranked) {
    const candidate = candidates.find((c) => c.title.id === item.id);
    const single = engine.predictScore(candidate.title, lib);
    assert.equal(item.predicted, single?.score ?? null);
  }
});

test("computeCompatibility with prepareCompatibility matches un-prepared computeCompatibility", () => {
  const mine = makeLibrary(24);
  const theirs = makeLibrary(24).map((t, i) => ({ ...t, score: 6 + ((i + 1) % 4), favorite: i % 5 === 0 }));
  theirs.push({ id: 999, kind: "anime", title: "Extra", score: 9.5, status: "completed", genres: ["Drama", "Music"], tags: [{ name: "Classical Music", rank: 90 }], community: 8.5, popularity: 50_000 });
  const myType = engine.computeBestoType(mine);
  const theirType = engine.computeBestoType(theirs);
  const direct = engine.computeCompatibility({ titles: mine, type: myType, favouriteCharacters: [10, 20] }, { titles: theirs, type: theirType, favouriteCharacters: [20, 30] });
  const prepared = engine.computeCompatibility(engine.prepareCompatibility({ titles: mine, type: myType, favouriteCharacters: [10, 20] }), { titles: theirs, type: theirType, favouriteCharacters: [20, 30] });
  assert.deepEqual(plain(prepared), plain(direct));
});

test("besto-type index persists profiles via KeyedCache, recomputes on quick-log changes/force, and clears on sign-out", async () => {
  const device = memoryDeviceCache();
  let libraryLoads = 0;
  let currentLib = makeLibrary(24);
  const sessionListeners = new Set();
  const quickLogListeners = new Set();

  function loadIndex() {
    const keyed = loadKeyedCache(device);
    const exports = {};
    vm.runInNewContext(compile("src/data/besto-type/index.ts"), {
      exports,
      Map, Set, WeakMap, Promise, Math, Date, Array, Object, JSON,
      require: (name) => ({
        react: { useState: (init) => [typeof init === "function" ? init() : init, () => {}], useEffect: () => {} },
        "../device-cache": { removeDeviceCache: device.removeDeviceCache },
        "../keyed-cache": keyed,
        "../quick-log": {
          getCachedQuickLogLibrary: () => currentLib,
          readCachedQuickLogLibrary: async () => currentLib,
          loadQuickLogLibrary: async () => { libraryLoads++; return currentLib; },
          subscribeQuickLogChanges: (fn) => { quickLogListeners.add(fn); return () => quickLogListeners.delete(fn); },
        },
        "../session": { onSessionChange: (fn) => { sessionListeners.add(fn); return () => sessionListeners.delete(fn); } },
        "./engine": engine,
        "./taxonomy": taxonomy,
      })[name] ?? {},
    });
    return exports;
  }

  const first = loadIndex();
  assert.equal(first.getCachedBestoProfile("u1"), null);
  const profile1 = await first.loadBestoProfile("u1", { own: true });
  assert.ok(profile1);
  assert.equal(first.getCachedBestoProfile("u1")?.name, profile1.name);
  await settle();

  // Restart with no in-memory library: persisted besto-profile cache serves without calling loadQuickLogLibrary.
  currentLib = null;
  const restarted = loadIndex();
  const profile2 = await restarted.loadBestoProfile("u1", { own: false });
  assert.deepEqual(plain(profile2), plain(profile1));
  assert.equal(libraryLoads, 0);
  assert.equal(restarted.getCachedBestoProfile("u1")?.name, profile1.name);

  // Quick-log change invalidates persisted entry and recomputes when library is present.
  currentLib = makeLibrary(24).map((t) => ({ ...t, genres: ["Action"], tags: [] }));
  for (const fn of quickLogListeners) fn("u1", 1);
  assert.equal(restarted.getCachedBestoProfile("u1")?.name, profile1.name, "peek still shows previous profile until recomputed");
  const profile3 = await restarted.loadBestoProfile("u1", { own: true });
  assert.notEqual(profile3.name, profile1.name);

  // Force recomputes even when library reference hasn't changed.
  currentLib = makeLibrary(24).map((t) => ({ ...t, genres: ["Comedy"], tags: [] }));
  const profile4 = await restarted.loadBestoProfile("u1", { own: true, force: true });
  assert.notEqual(profile4.name, profile3.name);

  // Sign-out clears in-memory profile cache.
  for (const fn of sessionListeners) fn("SIGNED_OUT", null);
  assert.equal(restarted.getCachedBestoProfile("u1"), null);
});

test("loadScorePrediction memoizes by (libraryRef, title.id) and invalidates when libraryRef or recommendations change", async () => {
  let library = [{ id: 1, score: 9 }];
  let saved = null;
  let calls = 0;
  const title = { id: 42, title: "Show 42", community: 8, genres: ["Drama"], watched: 0, score: null, status: null };
  const exports = {};
  vm.runInNewContext(compile("src/data/score-prediction.ts"), {
    exports,
    Map, Set, WeakMap, Number, Promise, Boolean,
    require: (name) => ({
      "./session": { currentUserId: () => "member" },
      "./quick-log": { readCachedQuickLogLibrary: async () => library },
      "./anilist/media-cache": { cachedMedia: () => null, readSavedMedia: async () => saved },
      "./besto-type": { predictScore: (_t, _lib, votes) => { calls++; return { score: votes.size ? 9 : 8, basis: 5, anchors: [] }; } },
    })[name] ?? {},
  });

  assert.equal((await exports.loadScorePrediction(title)).score, 8);
  assert.equal((await exports.loadScorePrediction(title)).score, 8);
  assert.equal(calls, 1, "same library reference and title id hits WeakMap memoization");

  saved = { anime: title, recommendations: [[1, 10]] };
  assert.equal((await exports.loadScorePrediction(title)).score, 9);
  assert.equal((await exports.loadScorePrediction(title)).score, 9);
  assert.equal(calls, 2, "votes entry uses voted memoization");

  library = [{ id: 1, score: 9 }];
  assert.equal((await exports.loadScorePrediction(title)).score, 9);
  assert.equal(calls, 3, "new library reference recomputes");
});
