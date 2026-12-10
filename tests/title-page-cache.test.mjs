import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const detail = (id, over = {}) => ({ anime: { id, title: `Title ${id}` }, ratings: 10, communityScore: 8, ...over });

// The three fetchers are counted, and the Quick Log change feed is a function the tests call.
function setup(options = {}) {
  const calls = { detail: 0, histogram: 0, distillation: 0 };
  const answers = { detail: (id) => detail(id), histogram: () => [{ score: 8, count: 3 }], distillation: () => ({ lowBound: 5, highBound: 9, tensDownweighted: false }), ...options.answers };
  const fetchers = {
    fetchAnimeDetail: async (id) => { calls.detail++; return answers.detail(id); },
    fetchAnimeRatingHistogram: async (id) => { calls.histogram++; return answers.histogram(id); },
    fetchAnimeDistillation: async (id) => { calls.distillation++; return answers.distillation(id); },
  };
  let announce = null;
  const quickLog = { subscribeQuickLogChanges: (listener) => { announce = listener; return () => undefined; } };
  const source = ts.transpileModule(fs.readFileSync("src/data/title-page-cache.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const keyed = loadKeyedCache(options.device ?? memoryDeviceCache());
  vm.runInNewContext(source, { exports, Map, Set, Date: options.date ?? Date, Array, Number, String, Boolean, Promise, Error, require: (name) => name === "./anime-detail" ? fetchers : name === "./quick-log" ? quickLog : keyed });
  return { cache: exports, calls, answers, announce: (user, id) => announce(user, id) };
}

test("a title opened twice reads its details once", async () => {
  const s = setup();
  await s.cache.loadAnimeDetail(5);
  assert.equal((await s.cache.loadAnimeDetail(5)).anime.id, 5);
  assert.equal(s.calls.detail, 1);
});

test("a fresh saved detail page is reused after a restart", async () => {
  const device = memoryDeviceCache();
  const first = setup({ device });
  await first.cache.loadAnimeDetail(5);
  const restarted = setup({ device });
  assert.equal((await restarted.cache.refreshAnimeDetail(5)).anime.id, 5);
  assert.equal(restarted.calls.detail, 0);
});

test("two titles are kept apart", async () => {
  const s = setup();
  await s.cache.loadAnimeDetail(1);
  assert.equal((await s.cache.loadAnimeDetail(2)).anime.id, 2);
  assert.equal(s.calls.detail, 2);
});

test("asking twice at once makes one request", async () => {
  const s = setup();
  const both = await Promise.all([s.cache.loadAnimeDetail(5), s.cache.loadAnimeDetail(5)]);
  assert.equal(s.calls.detail, 1);
  assert.equal(both[0], both[1]);
});

test("a title that is not found is null, and is asked about again next time", async () => {
  const s = setup({ answers: { detail: () => null } });
  assert.equal(await s.cache.loadAnimeDetail(9), null);
  assert.equal(await s.cache.loadAnimeDetail(9), null);
  assert.equal(s.calls.detail, 2);
  assert.equal(s.cache.peekAnimeDetail(9), null);
});

test("rating one title leaves another title fresh", async () => {
  const s = setup();
  await s.cache.loadAnimeDetail(5); await s.cache.loadAnimeDetail(6);
  s.announce("me", 5);
  await s.cache.loadAnimeDetail(6);
  await settle();
  assert.equal(s.calls.detail, 2);
});

test("a screen is told when a held copy of its title changes, and not for other titles", async () => {
  const s = setup();
  const heard = [];
  const stop = s.cache.subscribeTitle(5, () => heard.push(5));
  await s.cache.loadAnimeDetail(5);
  await s.cache.loadAnimeDetail(6);
  assert.deepEqual(heard, [5]);
  stop();
  s.announce("me", 5);
  assert.deepEqual(heard, [5], "after unsubscribing it hears nothing");
});

test("title pages stay fresh for 24 hours across launches", async () => {
  let now = 1_700_000_000_000;
  class Clock extends Date { static now() { return now; } }
  const device = memoryDeviceCache();
  const first = setup({ device, date: Clock });
  assert.equal(first.cache.TITLE_FRESH_MS, 24 * 60 * 60_000);
  await first.cache.loadAnimeDetail(5);
  assert.equal(first.calls.detail, 1);
  now += 23 * 60 * 60_000;
  const withinDay = setup({ device, date: Clock });
  assert.equal((await withinDay.cache.refreshAnimeDetail(5)).anime.id, 5);
  assert.equal(withinDay.calls.detail, 0);
});
