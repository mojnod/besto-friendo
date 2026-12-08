import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));

/** profile-cache.ts over a real keyed cache and device store, with AniList answers the test sets. */
function load(device = memoryDeviceCache(), answers = {}) {
  const calls = { stats: 0, feed: 0, reviews: 0 };
  const keyed = loadKeyedCache(device);
  const source = ts.transpileModule(fs.readFileSync("src/data/profile-cache.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Map, Set, Array, Promise, require: (name) => ({
    "./keyed-cache": keyed,
    "./anilist/activity": { fetchUserFeed: async () => { calls.feed++; return answers.feed ?? { posts: [], hasMore: false, page: 1 }; } },
    "./anilist/user-stats": { fetchUserStats: async () => { calls.stats++; return answers.stats === undefined ? { count: 3 } : answers.stats; } },
    "./anilist/users": { readSavedUserProfile: async () => null },
    "./profile-reviews": { fetchProfileReviews: async () => { calls.reviews++; return answers.reviews ?? []; } },
  })[name] ?? {} });
  return { cache: exports, calls, device };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a profile's tabs open from the copy saved on the device, with no request while it is fresh", async () => {
  const device = memoryDeviceCache();
  const first = load(device, { feed: { posts: [{ id: "1" }], hasMore: true, page: 1 }, reviews: [{ id: "r1" }], stats: { count: 9 } });
  await first.cache.paintProfileActivity("u1", () => undefined);
  await first.cache.paintProfileReviews("u1", () => undefined);
  await first.cache.paintProfileStats("u1", "anime", () => undefined);
  await settle();

  const second = load(device);
  const shown = [];
  await second.cache.paintProfileActivity("u1", (page, fresh) => shown.push(["activity", page.posts.length, fresh]));
  await second.cache.paintProfileReviews("u1", (reviews, fresh) => shown.push(["reviews", reviews.length, fresh]));
  await second.cache.paintProfileStats("u1", "anime", (stats, fresh) => shown.push(["stats", stats.count, fresh]));
  assert.deepEqual(plain(shown), [["activity", 1, false], ["reviews", 1, false], ["stats", 9, false]]);
  assert.deepEqual(plain(second.calls), { stats: 0, feed: 0, reviews: 0 });
});

test("stats AniList has none of are kept too, so the tab does not ask again", async () => {
  const run = load(undefined, { stats: null });
  await run.cache.paintProfileStats("u1", "manga", () => undefined);
  const shown = [];
  await run.cache.paintProfileStats("u1", "manga", (stats, fresh) => shown.push([stats, fresh]));
  assert.deepEqual(plain(shown), [[null, false]]);
  assert.equal(run.calls.stats, 1);
  assert.equal(run.cache.peekProfileStats("u1", "manga"), null);
  assert.equal(run.cache.peekProfileStats("u1", "anime"), undefined);
});

test("a refresh request makes each part ask AniList once, then the saved copies serve again", () => {
  const { cache } = load();
  assert.equal(cache.takeProfileRefresh("u1", "activity"), false);
  cache.requestProfileRefresh("u1");
  assert.equal(cache.takeProfileRefresh("u1", "activity"), true);
  assert.equal(cache.takeProfileRefresh("u1", "activity"), false);
  assert.equal(cache.takeProfileRefresh("u1", "library"), true);
  assert.equal(cache.takeProfileRefresh("u2", "library"), false);
  cache.requestProfileRefresh("u1");
  cache.forgetProfileCaches();
  assert.equal(cache.takeProfileRefresh("u1", "reviews"), false);
});

test("what the member does on their activity is kept in the saved page", async () => {
  const run = load(undefined, { feed: { posts: [{ id: "1", likeCount: 0 }], hasMore: false, page: 1 } });
  await run.cache.paintProfileActivity("u1", () => undefined);
  run.cache.patchProfileActivity("u1", (posts) => [{ id: "2", likeCount: 0 }, ...posts]);
  run.cache.patchProfileActivity("u1", (posts) => posts.map((post) => post.id === "1" ? { ...post, likeCount: 1 } : post));
  assert.deepEqual(plain(run.cache.peekProfileActivity("u1").posts), [{ id: "2", likeCount: 0 }, { id: "1", likeCount: 1 }]);
});
