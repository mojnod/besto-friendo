import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const globals = { Math, Map, Set, Date, Number, Object, Array, JSON, String, Promise, AbortController, setTimeout, clearTimeout };
const taxonomy = {};
vm.runInNewContext(compile("src/data/besto-type/taxonomy.ts"), { exports: taxonomy });
const engine = {};
vm.runInNewContext(compile("src/data/besto-type/engine.ts"), { exports: engine, require: () => taxonomy, ...globals });

const similar = {};
const statusOf = { COMPLETED: "completed", CURRENT: "watching", PLANNING: "plan", DROPPED: "dropped", PAUSED: "paused", REPEATING: "watching" };
vm.runInNewContext(compile("src/data/similar-people.ts"), {
  exports: similar, ...globals,
  require: (name) => ({
    "./anilist/client": { AniListError: class AniListError extends Error { constructor(message, status) { super(message); this.status = status; } } },
    "./besto-type/engine": engine,
    "./anilist/library": { appStatus: (status) => statusOf[status] ?? null, entryScore: (score) => score && score > 0 ? score : null },
    "./anilist/media": { mediaToAnime: (row) => ({ id: row.id, kind: row.type === "MANGA" ? "manga" : "anime", title: `T${row.id}`, episodes: row.episodes ?? 0, genres: row.genres ?? [], tags: [], popularity: row.popularity, community: 7.5, score: null, status: null }) },
    "./quick-log": { libraryStatus: (status) => status === "plan" ? "planned" : status === "paused" ? "on_hold" : status },
  })[name] ?? {},
});

const user = (id) => ({ id: String(id), name: `user${id}`, avatar: null });
const GENRES = [["Action", "Adventure"], ["Drama", "Romance"], ["Mystery", "Psychological"], ["Comedy", "Slice of Life"], ["Fantasy"], ["Sci-Fi", "Mecha"]];
/** A library of `count` titles from `first`, each scored by `score(index)`. */
const library = (count, score, first = 1) => Array.from({ length: count }, (_, index) => ({
  id: first + index, kind: "anime", title: `T${first + index}`, score: score(index), status: "completed", genres: GENRES[(first + index) % GENRES.length], tags: [], community: 7.5, popularity: 1000 * (first + index),
}));

test("seeds are the titles rated highest, and of those the least popular", () => {
  const titles = [
    { id: 1, score: 10, popularity: 900_000 }, { id: 2, score: 9.5, popularity: 4_000 }, { id: 3, score: 9, popularity: 60_000 },
    { id: 4, score: 6, popularity: 10 }, { id: 5, score: null, favorite: true, popularity: 2_000 }, { id: 6, score: 8, popularity: 500_000 },
  ];
  assert.deepEqual([...similar.pickSeeds(titles, 3)], [5, 2, 3]);
  assert.ok(!similar.pickSeeds(titles, 6).includes(4), "a title rated 6 says nothing about what they love");
  assert.deepEqual([...similar.pickSeeds([], 3)], []);
});

test("people who are fans of several seed titles are checked first, then fans and friends of friends in turn", () => {
  const fans = [[user(1), user(2), user(3)], [user(2), user(4)], [user(2), user(3)]];
  const order = similar.rankCandidates(fans, [user(10), user(11), user(1)], new Set(), 10).map((person) => person.id);
  assert.deepEqual([...order], ["2", "3", "1", "10", "4", "11"]);
});

test("you, the people you follow and the people already checked are never candidates", () => {
  const order = similar.rankCandidates([[user(1), user(2), user(3)]], [user(4), user(5)], new Set(["1", "4", "3"]), 10).map((person) => person.id);
  assert.deepEqual([...order], ["2", "5"]);
  assert.equal(similar.rankCandidates([[user(1), user(2), user(3)]], [], new Set(), 2).length, 2);
});

test("a member's list becomes taste titles, with favourites marked and custom-list repeats folded", () => {
  const media = (id, type = "ANIME") => ({ id, type, episodes: 12, genres: ["Drama"], popularity: 5 });
  const titles = similar.tasteListFrom({
    anime: { lists: [
      { isCustomList: false, entries: [{ mediaId: 1, status: "COMPLETED", score: 9, progress: 12, repeat: 1, media: media(1) }, { mediaId: 2, status: "PLANNING", score: 0, progress: 0, repeat: 0, media: media(2) }] },
      { isCustomList: true, entries: [{ mediaId: 1, status: "COMPLETED", score: 3, progress: 1, repeat: 0, media: media(1) }, null] },
    ] },
    manga: { lists: [{ isCustomList: false, entries: [{ mediaId: 30, status: "CURRENT", score: 7.5, progress: 40, repeat: 0, media: media(30, "MANGA") }] }] },
    User: { favourites: { anime: { nodes: [{ id: 2 }] }, manga: { nodes: [] } } },
  });
  const byId = new Map(titles.map((title) => [title.id, title]));
  assert.equal(titles.length, 3);
  assert.equal(byId.get(1).score, 9);
  assert.equal(byId.get(1).watched, 12);
  assert.equal(byId.get(1).rewatches, 1);
  assert.equal(byId.get(2).score, null);
  assert.equal(byId.get(2).status, "planned");
  assert.equal(byId.get(2).favorite, true);
  assert.equal(byId.get(30).kind, "manga");
  assert.equal(byId.get(30).watched, 40);
});

test("a match needs enough titles rated in common, and agreeing taste scores higher than opposite taste", () => {
  const mine = library(30, (index) => index % 3 === 0 ? 9 : index % 3 === 1 ? 7 : 5);
  const alike = library(30, (index) => index % 3 === 0 ? 9.5 : index % 3 === 1 ? 7 : 4.5);
  const opposite = library(30, (index) => index % 3 === 0 ? 4 : index % 3 === 1 ? 7 : 9.5);
  const few = library(SIMILAR_MIN_SHARED_MINUS_ONE(), (index) => index % 3 === 0 ? 9 : 5);
  const a = similar.scorePerson(user(1), mine, null, alike);
  const b = similar.scorePerson(user(2), mine, null, opposite);
  assert.ok(a && b);
  assert.equal(a.shared, 30);
  assert.ok(a.percent > b.percent, `${a.percent} should beat ${b.percent}`);
  assert.equal(similar.scorePerson(user(3), mine, null, few), null);
  assert.equal(similar.scorePerson(user(4), mine, null, []), null);
});

function SIMILAR_MIN_SHARED_MINUS_ONE() { return similar.SIMILAR_MIN_SHARED - 1; }

function deps({ lists, saved = null, followed = [], fans = [], failing = [] }) {
  const writes = [];
  const read = [];
  return {
    writes, read,
    deps: {
      fans: async () => fans,
      following: async (id) => ({ users: id === "f1" ? [user(50)] : [] }),
      followingIds: async () => followed,
      tasteList: async (id) => { read.push(id); if (failing.includes(id)) throw new Error("Private User"); return lists[id] ?? []; },
      read: async () => saved,
      write: (_, scan) => writes.push(scan),
      wait: async () => undefined,
      now: () => 5_000,
      random: () => 0.5,
    },
  };
}

test("a scan checks the candidates, keeps the good matches and saves what it checked", async () => {
  const mine = library(30, (index) => index % 2 ? 9 : 5);
  const lists = { 1: library(30, (index) => index % 2 ? 9.5 : 4.5), 2: library(5, () => 9), 3: library(30, (index) => index % 2 ? 4 : 9.5), 50: library(30, (index) => index % 2 ? 9 : 5) };
  const run = deps({ lists, followed: ["f1"], fans: [[user(1), user(2), user("me")], [user(3), user(4)]], failing: ["4"] });
  const progress = [];
  const scan = await similar.scanSimilarPeople({ userId: "me", myTitles: mine, myType: null, deps: run.deps, onProgress: (step) => progress.push(step.checked) });
  assert.deepEqual([...run.read].sort(), ["1", "2", "3", "4", "50"]);
  assert.ok(!run.read.includes("me") && !run.read.includes("f1"));
  const ids = scan.people.map((person) => person.userId);
  assert.ok(ids.includes("1") && ids.includes("50"), "close matches are kept");
  assert.ok(!ids.includes("2"), "five titles in common is too few to say");
  assert.ok(!ids.includes("4"), "a private list is skipped");
  assert.ok(scan.people[0].percent >= scan.people.at(-1).percent);
  assert.deepEqual([...scan.checked].sort(), ["1", "2", "3", "4", "50"]);
  assert.equal(scan.at, 5_000);
  assert.equal(run.writes.length, 2, "saves an incremental checkpoint every 4 candidates plus the final scan");
  assert.equal(run.writes[0].checked.length, 4);
  assert.equal(run.writes[0].at, 0);
  assert.equal(run.writes[1].at, 5_000);
  assert.deepEqual([...progress], [0, 1, 2, 3, 4, 5]);
});

test("a later scan skips people already checked and keeps earlier matches, minus people since followed", async () => {
  const mine = library(30, (index) => index % 2 ? 9 : 5);
  const earlier = [{ userId: "7", username: "user7", avatarUrl: null, percent: 90, shared: 20, typeName: null }, { userId: "8", username: "user8", avatarUrl: null, percent: 70, shared: 20, typeName: null }];
  const run = deps({ lists: {}, saved: { people: earlier, checked: ["1", "7", "8"], at: 10 }, followed: ["8"], fans: [[user(1), user(2)]] });
  const scan = await similar.scanSimilarPeople({ userId: "me", myTitles: mine, myType: null, deps: run.deps });
  assert.deepEqual([...run.read], ["2"]);
  assert.deepEqual([...scan.people.map((person) => person.userId)], ["7"]);
  assert.deepEqual([...scan.checked], ["2", "1", "7", "8"]);
});

test("a scan stopped part-way keeps its finds but is not saved as fresh", async () => {
  const mine = library(30, (index) => index % 2 ? 9 : 5);
  const controller = new AbortController();
  const run = deps({ lists: { 1: library(30, (index) => index % 2 ? 9 : 5) }, saved: { people: [], checked: [], at: 0 }, fans: [[user(1), user(2), user(3)]] });
  run.deps.tasteList = async (id) => { run.read.push(id); controller.abort(); return library(30, (index) => index % 2 ? 9 : 5); };
  const scan = await similar.scanSimilarPeople({ userId: "me", myTitles: mine, myType: null, deps: run.deps, signal: controller.signal });
  assert.deepEqual([...run.read], ["1"]);
  assert.deepEqual([...scan.people.map((person) => person.userId)], ["1"]);
  assert.equal(scan.at, 0);
  assert.equal(similar.similarScanFresh(scan, 1_000), false);
  assert.equal(similar.similarScanFresh({ people: [], checked: [], at: 1_000 }, 1_000 + similar.SIMILAR_FRESH_MS - 1), true);
});

test("incremental checkpoints persist checked candidates before a later abort", async () => {
  const mine = library(30, (index) => index % 2 ? 9 : 5);
  const controller = new AbortController();
  const fans = [[user(1), user(2), user(3), user(4), user(5), user(6)]];
  const lists = Object.fromEntries([1, 2, 3, 4, 5, 6].map((id) => [id, library(30, (index) => index % 2 ? 9 : 5)]));
  const run = deps({ lists, saved: { people: [], checked: [], at: 0 }, fans });
  run.deps.tasteList = async (id) => {
    run.read.push(id);
    if (id === "5") controller.abort();
    return lists[id];
  };
  const scan = await similar.scanSimilarPeople({ userId: "me", myTitles: mine, myType: null, deps: run.deps, signal: controller.signal });
  assert.equal(run.writes.length, 2);
  assert.deepEqual([...run.writes[0].checked].sort(), ["1", "2", "3", "4"]);
  assert.equal(run.writes[0].at, 0);
  assert.deepEqual([...scan.checked].sort(), ["1", "2", "3", "4", "5"]);
  assert.equal(scan.at, 0);
});

test("useSimilarPeople loads saved matches without auto-scanning and scans only when refresh is called", async () => {
  const hooks = [];
  let cursor = 0, pending = [], scanCalls = 0;
  let savedScan = { people: [{ userId: "9", username: "user9", avatarUrl: null, percent: 88, shared: 22, typeName: null }], checked: ["9"], at: 1 };
  const myLib = library(15, () => 8);
  const changed = (before, deps) => !before || deps.some((dep, index) => dep !== before.deps[index]);
  const react = {
    useState(initial) { const i = cursor++; if (!(i in hooks)) hooks[i] = { value: typeof initial === "function" ? initial() : initial }; return [hooks[i].value, (next) => { hooks[i].value = typeof next === "function" ? next(hooks[i].value) : next; }]; },
    useCallback(fn, deps) { const i = cursor++; if (changed(hooks[i], deps)) hooks[i] = { deps, fn }; return hooks[i].fn; },
    useMemo(fn, deps) { const i = cursor++; if (changed(hooks[i], deps)) hooks[i] = { deps, value: fn() }; return hooks[i].value; },
    useEffect(fn, deps) { const i = cursor++; if (changed(hooks[i], deps)) pending.push(() => { hooks[i]?.cleanup?.(); hooks[i] = { deps, cleanup: fn() }; }); },
  };
  const hookModule = {};
  vm.runInNewContext(compile("src/data/use-similar-people.ts"), {
    exports: hookModule,
    ...globals,
    require: (name) => ({
      react,
      "./auth": { auth: { getSession: async () => ({ data: { session: { user: { id: "me" } } } }) } },
      "./app-data": { useLibraryData: () => ({ library: myLib }) },
      "./besto-type": { loadBestoProfile: async () => null },
      "./quick-log": { getCachedQuickLogLibrary: () => myLib, loadQuickLogLibrary: async () => myLib, readCachedQuickLogLibrary: async () => myLib },
      "./similar-people": {
        ...similar,
        readSimilarScan: async () => savedScan,
        scanSimilarPeople: async ({ onProgress }) => {
          scanCalls++;
          const next = { people: [{ userId: "10", username: "user10", avatarUrl: null, percent: 92, shared: 25, typeName: null }], checked: ["9", "10"], at: Date.now() };
          savedScan = next;
          onProgress?.({ people: next.people, checked: 1, total: 1 });
          return next;
        },
      },
    })[name] ?? {},
  });
  const render = () => { cursor = 0; pending = []; const state = hookModule.useSimilarPeople(true); pending.forEach((effect) => effect()); return state; };
  const settle = async () => {
    let state;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < 10; i++) await Promise.resolve();
      state = render();
    }
    return state;
  };
  render();
  let state = await settle();
  assert.equal(scanCalls, 0, "merely opening the Users tab does not trigger a scan");
  assert.equal(state.known, true);
  assert.equal(state.scanning, false);
  assert.equal(state.needsScan, true);
  assert.deepEqual(state.people.map((person) => person.userId), ["9"]);

  await state.refresh();
  state = await settle();
  assert.equal(scanCalls, 1);
  assert.equal(state.scanning, false);
  assert.equal(state.needsScan, false);
  assert.deepEqual(state.people.map((person) => person.userId), ["10"]);
});

test("scanSimilarPeople batches taste list reads and falls back per-user if a batch fails", async () => {
  const mine = library(30, (index) => index % 2 ? 9 : 5);
  const lists = {
    1: library(30, (index) => index % 2 ? 9.5 : 4.5),
    2: library(30, (index) => index % 2 ? 9 : 5),
    3: library(30, (index) => index % 2 ? 8.5 : 5.5),
    4: library(30, (index) => index % 2 ? 9 : 5),
    5: library(30, (index) => index % 2 ? 9 : 5),
  };
  const batches = [];
  const singles = [];
  let batchAttempt = 0;
  const run = deps({ lists, fans: [[user(1), user(2), user(3), user(4), user(5)]] });
  run.deps.tasteLists = async (ids) => {
    batches.push([...ids]);
    batchAttempt += 1;
    if (batchAttempt === 2) throw new Error("Simulated batch failure");
    const out = new Map();
    for (const id of ids) out.set(id, lists[id] ?? []);
    return out;
  };
  run.deps.tasteList = async (id) => {
    singles.push(id);
    return lists[id] ?? [];
  };
  const scan = await similar.scanSimilarPeople({ userId: "me", myTitles: mine, myType: null, deps: run.deps });
  assert.deepEqual(batches, [["1", "2"], ["3", "4"]]);
  assert.deepEqual(singles, ["3", "4", "5"], "failed second batch and final odd candidate fell back to per-user reads");
  assert.equal(scan.people.length, 5);
  assert.equal(scan.checked.length, 5);
});
