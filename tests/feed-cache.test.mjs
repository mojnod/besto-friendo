import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));
const item = (key, over = {}) => ({ key, kind: "review", userId: "u1", username: "kai", avatar: null, membershipTier: "free", title: `post ${key}`, detail: "", action: "reviewed", reportId: key, activityKey: `review:${key}`, cover: null, mediaUrls: [], posters: [], malId: 1, at: "2026-01-01T00:00:00Z", likeCount: 0, liked: false, commentCount: 0, ...over });

function setup(initial = {}) {
  const device = memoryDeviceCache(initial);
  const source = ts.transpileModule(fs.readFileSync("src/data/feed-cache.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const keyed = loadKeyedCache(device);
  vm.runInNewContext(source, { exports, Map, Date, Array, Boolean, require: () => keyed });
  return { cache: exports, device };
}

test("pre-consent feed caches are discarded, including buffered anonymous moments", async () => {
  const moment = item("anonymous", { kind: "moment", userId: "private-owner" });
  const s = setup({ "feed:me:Global": { v: 2, at: Date.now(), value: { items: [moment], hasMore: true } } });
  assert.equal(await s.cache.readCachedFeed("me", "Global"), null);
});

test("feeds from before anonymous Global announcements are discarded", async () => {
  const s = setup({ "feed:me:Global": { v: 3, at: Date.now(), value: { items: [item("old")], hasMore: false } } });
  assert.equal(await s.cache.readCachedFeed("me", "Global"), null);
});

test("each member's and each feed's copy is separate", async () => {
  const s = setup();
  s.cache.writeFeed("me", "Global", { items: [item("1", { liked: true })], hasMore: false });
  assert.equal(await s.cache.readCachedFeed("someone-else", "Global"), null, "another member");
  assert.equal(await s.cache.readCachedFeed("me", "Following"), null, "the other feed");
  assert.equal(await s.cache.readCachedFeed(null, "Global"), null, "a signed-out visitor");
});

test("old shared Top/Latest snapshots are discarded", async () => {
  const s = setup({ "feed:me:Following:activity-v2": { v: 4, at: Date.now(), value: { items: [item("old")], hasMore: true } } });
  assert.equal(await s.cache.readCachedFeed("me", "Following", "Latest"), null);
  assert.equal(await s.cache.readCachedFeed("me", "Following", "Top"), null);
});

test("ranked Top snapshots are discarded when the previous working feed reader is restored", async () => {
  const s = setup({ "feed:me:Following:activity-v2:Top": { v: 5, at: Date.now(), value: { items: [], hasMore: false } } });
  assert.equal(await s.cache.readCachedFeed("me", "Following", "Top"), null);
});

test("a copy under a minute old is fresh, an older or empty one is not", () => {
  const s = setup();
  const now = 5_000_000;
  assert.equal(s.cache.feedFresh({ items: [], hasMore: false, at: now - 59_000 }, now), true);
  assert.equal(s.cache.feedFresh({ items: [], hasMore: false, at: now - 61_000 }, now), false);
  assert.equal(s.cache.feedFresh({ items: [], hasMore: false, at: 0 }, now), false);
});

test("a saved copy that is not a feed page is ignored", async () => {
  const s = setup({ "feed:me:Global": { nonsense: true }, "feed:me:Following:activity-v2": { items: "no", hasMore: true, at: 1 } });
  assert.equal(await s.cache.readCachedFeed("me", "Global"), null);
  assert.equal(await s.cache.readCachedFeed("me", "Following"), null);
});

test("signing out forgets every held feed", async () => {
  const s = setup();
  s.cache.writeFeed("me", "Global", { items: [item("1")], hasMore: false });
  s.cache.writeFeed("me", "Following", { items: [item("2")], hasMore: false });
  s.cache.forgetFeeds();
  s.device.store.clear();
  assert.equal(await s.cache.readCachedFeed("me", "Global"), null);
  assert.equal(await s.cache.readCachedFeed("me", "Following"), null);
});

// Something the member did changes what the feeds show, so a recent copy is no longer good enough.
test("a copy from before the feeds were marked out of date is not fresh, however recent", () => {
  const s = setup();
  const now = 10_000_000;
  const before = { items: [], hasMore: false, at: now - 5_000 };
  assert.equal(s.cache.feedFresh(before, now), true);
  s.cache.invalidateFeeds(now - 1_000);
  assert.equal(s.cache.feedFresh(before, now), false);
});

test("a copy whose request started after the change is fresh again", () => {
  const s = setup();
  const now = 10_000_000;
  s.cache.invalidateFeeds(now - 3_000);
  assert.equal(s.cache.feedFresh({ items: [], hasMore: false, at: now - 2_000 }, now), true);
});

test("a request that started before the change and finished after it is still out of date", () => {
  const s = setup();
  const startedAt = 10_000_000;
  s.cache.invalidateFeeds(startedAt + 500);
  assert.equal(s.cache.feedFresh({ items: [], hasMore: false, at: startedAt }, startedAt + 2_000), false);
});

test("committed mutations notify active screens and unsubscribed screens stop refreshing", () => {
  const s = setup();
  let changes = 0;
  const stop = s.cache.subscribeFeedsInvalidated(() => { changes++; });
  s.cache.invalidateFeeds(10);
  assert.equal(changes, 1);
  stop();
  s.cache.invalidateFeeds(20);
  assert.equal(changes, 1);
});

test("chronological Top snapshots from the rollback are discarded", async () => {
  const s = setup({ "feed:me:Following:activity-v2:Top": { v: 6, at: Date.now(), value: { items: [], hasMore: false } } });
  assert.equal(await s.cache.readCachedFeed("me", "Following", "Top"), null);
});

test("feed pages from before missing review scores were filled are refreshed after an update", async () => {
  const s = setup({ "feed:me:Global": { v: 8, at: Date.now(), value: { items: [item("old")], hasMore: false } } });
  assert.equal(await s.cache.readCachedFeed("me", "Global"), null);
});


test("feeds cached before rewatch labels are introduced are discarded", async () => {
  const s = setup({ "feed:me:You:activity-v2": { v: 1, at: Date.now(), value: { items: [item("old")], hasMore: false } } });
  assert.equal(await s.cache.readCachedFeed("me", "You"), null);
});
