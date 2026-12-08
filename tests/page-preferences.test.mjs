import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (path) => ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const preferences = {};
vm.runInNewContext(compile("src/data/page-preferences.ts"), { exports: preferences, Map, Set, Promise });
const { createPagePreferenceStore, PAGE_PREFERENCES, pagePreferenceStorageKey: key } = preferences;
function storage() {
  const values = new Map();
  return { values, getItem: async (name) => values.get(name) ?? null, setItem: async (name, value) => { values.set(name, value); } };
}
function deferred() { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; }
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("every page sort and the Followed filter restore independently after a fresh launch", async () => {
  const disk = storage();
  const first = createPagePreferenceStore(disk);
  for (const [name, choices] of Object.entries(PAGE_PREFERENCES)) {
    assert.equal(first.get(name), choices[0]);
    await first.set(name, choices.at(-1));
  }
  const relaunched = createPagePreferenceStore(disk);
  await Promise.all(Object.keys(PAGE_PREFERENCES).map((name) => relaunched.load(name)));
  for (const [name, choices] of Object.entries(PAGE_PREFERENCES)) assert.equal(relaunched.get(name), choices.at(-1));
});

test("poster score and status choices persist independently, preserving an older Library score preference", async () => {
  const disk = storage(); disk.values.set("besto-library-preferences.v1", JSON.stringify({ showRatings: false }));
  const first = createPagePreferenceStore(disk);
  await first.load("showPosterScores"); await first.load("showPosterStatuses");
  assert.equal(first.get("showPosterScores"), false);
  assert.equal(first.get("showPosterStatuses"), true);
  await first.set("showPosterScores", true); await first.set("showPosterStatuses", false);
  const next = createPagePreferenceStore(disk);
  await next.load("showPosterScores"); await next.load("showPosterStatuses");
  assert.equal(next.get("showPosterScores"), true, "an explicit new score choice takes priority over the legacy value");
  assert.equal(next.get("showPosterStatuses"), false);
});

test("missing, corrupted, obsolete and incorrectly typed settings keep the page default", async () => {
  for (const raw of [null, "broken JSON", '"Removed sort"', "true", "{}", "[]", '"__proto__"']) {
    const disk = storage();
    disk.values.set(key("communitySort"), raw);
    const store = createPagePreferenceStore(disk);
    await store.load("communitySort");
    assert.equal(store.get("communitySort"), "Top");
  }
  const disk = storage();
  disk.values.set(key("episodeChatFollowed"), '"false"');
  const store = createPagePreferenceStore(disk);
  await store.load("episodeChatFollowed");
  assert.equal(store.get("episodeChatFollowed"), false);
});

test("a delayed saved sort cannot overwrite a new choice, even a choice of the default", async () => {
  for (const next of ["Top", "Latest"]) {
    const read = deferred();
    const store = createPagePreferenceStore({ ...storage(), getItem: () => read.promise });
    const pending = store.load("communitySort");
    await store.set("communitySort", next);
    read.resolve('"Latest"');
    await pending;
    assert.equal(store.get("communitySort"), next);
  }
});

test("rapid toggle writes stay ordered and functional changes use the latest choice", async () => {
  const disk = storage();
  const blockedWrite = deferred();
  const calls = [];
  const store = createPagePreferenceStore({ ...disk, setItem: async (name, value) => {
    calls.push(value);
    if (calls.length === 1) await blockedWrite.promise;
    disk.values.set(name, value);
  } });
  const first = store.set("episodeChatFollowed", (previous) => !previous);
  const second = store.set("episodeChatFollowed", (previous) => !previous);
  await tick();
  assert.deepEqual(calls, ["true"], "the second write waits for the first");
  assert.equal(store.get("episodeChatFollowed"), false);
  blockedWrite.resolve();
  await Promise.all([first, second]);
  assert.equal(disk.values.get(key("episodeChatFollowed")), "false");
});

test("mounted copies share updates, hydrate once, and remove their subscriptions", async () => {
  const disk = storage();
  disk.values.set(key("episodeChatSort"), '"Airing time"');
  let reads = 0;
  const store = createPagePreferenceStore({ ...disk, getItem: async (name) => { reads++; return disk.getItem(name); } });
  let first = 0, second = 0, other = 0;
  const stopFirst = store.subscribe("episodeChatSort", () => first++);
  const stopSecond = store.subscribe("episodeChatSort", () => second++);
  const stopOther = store.subscribe("librarySort", () => other++);
  await store.load("episodeChatSort"); await store.load("librarySort");
  assert.equal(reads, 2);
  assert.equal(first, 1); assert.equal(second, 1); assert.equal(other, 0);
  stopFirst();
  await store.set("episodeChatSort", "Recent");
  assert.equal(first, 1); assert.equal(second, 2); assert.equal(other, 0);
  stopSecond(); stopOther();
});

test("storage failures leave controls usable and later saves can recover", async () => {
  let failing = true;
  const disk = storage();
  const store = createPagePreferenceStore({
    getItem: async () => { throw new Error("read failed"); },
    setItem: async (name, value) => { if (failing) throw new Error("write failed"); await disk.setItem(name, value); },
  });
  await store.load("librarySort");
  await store.set("librarySort", "Rating");
  assert.equal(store.get("librarySort"), "Rating");
  failing = false;
  await store.set("librarySort", "Title");
  assert.equal(disk.values.get(key("librarySort")), '"Title"');
});

test("invalid changes do not replace a valid preference or write to disk", async () => {
  const disk = storage();
  const store = createPagePreferenceStore(disk);
  await store.set("librarySort", "Removed option");
  assert.equal(store.get("librarySort"), "Recent");
  assert.equal(disk.values.size, 0);
});

test("the React hook reads restored choices and keeps its setter when a screen rerenders", async () => {
  const disk = storage();
  disk.values.set(key("episodeChatFollowed"), "true");
  const cells = [], cleanups = [];
  let index = 0;
  const react = {
    useCallback(fn, deps) {
      const cell = cells[index] ?? (cells[index] = {}); index++;
      if (!cell.deps || deps.some((value, at) => value !== cell.deps[at])) { cell.fn = fn; cell.deps = deps; }
      return cell.fn;
    },
    useSyncExternalStore(subscribe, snapshot) {
      const cell = cells[index] ?? (cells[index] = {}); index++;
      if (cell.subscribe !== subscribe) { cell.unsubscribe?.(); cell.subscribe = subscribe; cell.unsubscribe = subscribe(() => {}); cleanups.push(cell.unsubscribe); }
      return snapshot();
    },
  };
  const exports = {};
  vm.runInNewContext(compile("src/data/use-page-preference.ts"), { exports, require: (name) => name === "react" ? react : name.includes("async-storage") ? disk : preferences });
  const render = () => { index = 0; return exports.usePagePreference("episodeChatFollowed"); };
  const initial = render();
  await tick();
  const restored = render();
  assert.equal(restored[0], true);
  assert.equal(restored[1], initial[1]);
  restored[1]((previous) => !previous);
  await tick();
  assert.equal(render()[0], false);
  assert.equal(disk.values.get(key("episodeChatFollowed")), "false");
  cleanups.forEach((cleanup) => cleanup());
});
