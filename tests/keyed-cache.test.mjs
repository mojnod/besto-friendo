import test from "node:test";
import assert from "node:assert/strict";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// A clock the tests move, a counted fetch they can hold, and a cache made with the options a test wants.
function setup(overrides = {}) {
  const device = overrides.device ?? memoryDeviceCache();
  const module = loadKeyedCache(device);
  const clock = { now: 1_000_000 };
  const fetches = { count: 0, value: "v1", fail: false, hold: null };
  const cache = module.createKeyedCache({ name: "t", version: 1, ttlMs: 30_000, maxEntries: 3, persist: true, now: () => clock.now, ...overrides.options });
  const fetch = async () => {
    fetches.count++;
    if (fetches.hold) await fetches.hold;
    if (fetches.fail) throw new Error("offline");
    return fetches.value;
  };
  return { module, cache, device, clock, fetches, fetch };
}

// ---- TTL
test("an entry is fresh for the time to live, and stale after", () => {
  const s = setup();
  s.cache.write("a", "x");
  const entry = s.cache.peek("a");
  assert.equal(s.cache.isFresh(entry), true);
  s.clock.now += 29_999;
  assert.equal(s.cache.isFresh(entry), true);
  s.clock.now += 2;
  assert.equal(s.cache.isFresh(entry), false);
});

test("an entry that was marked stale, or never had a time, is not fresh", () => {
  const s = setup();
  assert.equal(s.cache.isFresh({ value: "x", at: 0 }), false);
});

// ---- LRU
test("past the limit the least recently used entry goes first", () => {
  const s = setup();
  for (const key of ["a", "b", "c"]) s.cache.write(key, key);
  s.cache.peek("a");
  s.cache.write("d", "d");
  assert.deepEqual(plain(s.cache.keys()), ["c", "a", "d"]);
  assert.equal(s.cache.peek("b"), undefined);
});

test("writing an entry again does not use up a second place", () => {
  const s = setup();
  for (const key of ["a", "b", "c"]) s.cache.write(key, key);
  s.cache.write("a", "a2");
  s.cache.write("b", "b2");
  assert.deepEqual(plain(s.cache.keys()).sort(), ["a", "b", "c"]);
  assert.equal(s.cache.peek("a").value, "a2");
});

test("the limit holds on the device too: an entry pushed out is removed from it", async () => {
  const s = setup();
  for (const key of ["a", "b", "c"]) s.cache.write(key, key);
  await settle();
  s.cache.write("d", "d");
  await settle(); await settle();
  assert.equal(s.device.stored("t:a"), null, "the oldest saved copy is gone");
  assert.notEqual(s.device.stored("t:d"), null);
  assert.deepEqual(s.device.stored("t:__index"), ["b", "c", "d"]);
});

test("the limit holds across a restart, because the list of saved keys is saved", async () => {
  const device = memoryDeviceCache();
  const first = setup({ device });
  for (const key of ["a", "b", "c"]) first.cache.write(key, key);
  await settle(); await settle();
  const second = setup({ device });
  second.cache.write("d", "d");
  await settle(); await settle();
  assert.equal(device.stored("t:a"), null);
});

// ---- versions and saved copies
test("a saved copy comes back after memory is forgotten, with the time it was saved", async () => {
  const s = setup();
  s.cache.write("a", { n: 1 }, 777);
  await settle();
  s.cache.forget();
  const read = await s.cache.read("a");
  assert.deepEqual(plain(read.value), { n: 1 });
  assert.equal(read.at, 777);
});

test("a saved copy of another version is dropped and never read", async () => {
  const device = memoryDeviceCache({ "t:a": { v: 0, at: 5, value: "old shape" } });
  const s = setup({ device });
  assert.equal(await s.cache.read("a"), null);
  assert.equal(device.stored("t:a"), null, "and removed so it is not tried again");
});

test("a saved value in the old layout, or that is not an entry at all, is dropped", async () => {
  const device = memoryDeviceCache({ "t:a": { items: [], at: 5 }, "t:b": "nonsense" });
  const s = setup({ device });
  assert.equal(await s.cache.read("a"), null);
  assert.equal(await s.cache.read("b"), null);
});

test("a saved copy the app cannot rebuild is dropped", async () => {
  const device = memoryDeviceCache({ "t:a": { v: 1, at: 5, value: { bad: true } } });
  const s = setup({ device, options: { persist: { serialize: (value) => value, deserialize: (saved) => Array.isArray(saved) ? saved : null } } });
  assert.equal(await s.cache.read("a"), null);
  assert.equal(device.stored("t:a"), null);
});

test("values that are not plain JSON are saved and rebuilt through the given functions", async () => {
  const options = { persist: { serialize: (map) => [...map], deserialize: (saved) => Array.isArray(saved) ? new Map(saved) : null } };
  const s = setup({ options });
  s.cache.write("a", new Map([[1, "one"], [2, "two"]]));
  await settle();
  s.cache.forget();
  const read = await s.cache.read("a");
  assert.equal(read.value.get(2), "two");
});

test("a cache that does not save never touches the device", async () => {
  const s = setup({ options: { persist: false } });
  s.cache.write("a", "x");
  await settle();
  assert.deepEqual([...s.device.store.keys()], []);
  s.cache.forget();
  assert.equal(await s.cache.read("a"), null);
});

test("one member's key never reads another's", async () => {
  const s = setup();
  s.cache.write("me", "mine");
  assert.equal(await s.cache.read("someone"), null);
});

test("a write that lands while the device is being read is the one kept", async () => {
  const device = memoryDeviceCache({ "t:a": { v: 1, at: 1, value: "old" } });
  const s = setup({ device });
  const reading = s.cache.read("a");
  s.cache.write("a", "new", 2);
  assert.equal((await reading).value, "new");
});

// ---- sharing, stale-while-revalidate, back-off
test("callers asking together share one request", async () => {
  const s = setup();
  let open;
  s.fetches.hold = new Promise((resolve) => { open = resolve; });
  const all = [s.cache.load("a", s.fetch), s.cache.load("a", s.fetch), s.cache.get("a", s.fetch)];
  await settle();
  open();
  await Promise.all(all);
  assert.equal(s.fetches.count, 1);
});

test("a fresh entry is returned with no request", async () => {
  const s = setup();
  s.cache.write("a", "kept");
  assert.equal(await s.cache.get("a", s.fetch), "kept");
  assert.equal(s.fetches.count, 0);
});

test("a stale entry is returned at once and refreshed behind, and the next caller gets the new one", async () => {
  const s = setup();
  s.cache.write("a", "old");
  s.clock.now += 60_000;
  s.fetches.value = "new";
  assert.equal(await s.cache.get("a", s.fetch), "old");
  await settle(); await settle();
  assert.equal(s.fetches.count, 1);
  assert.equal(await s.cache.get("a", s.fetch), "new");
});

test("with nothing held the request is waited for, and kept", async () => {
  const s = setup();
  assert.equal(await s.cache.get("a", s.fetch), "v1");
  assert.equal(s.cache.peek("a").value, "v1");
  assert.equal(s.fetches.count, 1);
});

test("a failed request with nothing held is an error, and the next try asks again", async () => {
  const s = setup();
  s.fetches.fail = true;
  await assert.rejects(() => s.cache.get("a", s.fetch), /offline/);
  assert.equal(s.cache.peek("a"), undefined);
  s.fetches.fail = false;
  assert.equal(await s.cache.get("a", s.fetch), "v1");
});

test("a failed refresh behind a stale entry is quiet, and the network is left alone for the back-off", async () => {
  const s = setup();
  s.cache.write("a", "old");
  s.clock.now += 60_000;
  s.fetches.fail = true;
  assert.equal(await s.cache.get("a", s.fetch), "old");
  await settle(); await settle();
  assert.equal(s.fetches.count, 1);
  s.clock.now += 30_000;
  await s.cache.get("a", s.fetch); await settle(); await settle();
  assert.equal(s.fetches.count, 1, "within the minute");
  s.clock.now += 40_000;
  await s.cache.get("a", s.fetch); await settle(); await settle();
  assert.equal(s.fetches.count, 2, "after it");
});

test("a caller that gives up stops waiting, and the request still finishes and is kept", async () => {
  const s = setup();
  let open;
  s.fetches.hold = new Promise((resolve) => { open = resolve; });
  const controller = new AbortController();
  const waiting = s.cache.load("a", s.fetch, controller.signal);
  await settle();
  controller.abort();
  await assert.rejects(() => waiting, (cause) => s.module.isAbort(cause));
  open();
  await settle(); await settle();
  assert.equal(s.cache.peek("a").value, "v1");
  assert.equal(s.fetches.count, 1);
});

test("a caller whose signal is already aborted starts nothing", async () => {
  const s = setup();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => s.cache.load("a", s.fetch, controller.signal), (cause) => s.module.isAbort(cause));
  assert.equal(s.fetches.count, 0);
});

test("an entry counts as of when its request started", async () => {
  const s = setup();
  let open;
  s.fetches.hold = new Promise((resolve) => { open = resolve; });
  const loading = s.cache.load("a", s.fetch);
  await settle();
  s.clock.now += 10_000;
  open();
  await loading;
  assert.equal(s.cache.peek("a").at, 1_000_000, "the start, not the finish");
});

// ---- marking stale
test("marking one entry stale keeps its value to show, and a later get refreshes it", async () => {
  const s = setup();
  s.cache.write("a", "old");
  s.cache.invalidate("a");
  assert.equal(s.cache.peek("a").value, "old");
  assert.equal(s.cache.isFresh(s.cache.peek("a")), false);
  s.fetches.value = "new";
  assert.equal(await s.cache.get("a", s.fetch), "old");
  await settle(); await settle();
  assert.equal(s.cache.peek("a").value, "new");
});

test("marking an entry stale twice, or one that is not held, tells nobody twice", () => {
  const s = setup();
  s.cache.write("a", "x");
  const heard = [];
  s.cache.subscribe((key) => heard.push(key));
  s.cache.invalidate("a");
  s.cache.invalidate("a");
  s.cache.invalidate("missing");
  assert.deepEqual(plain(heard), ["a"]);
});

test("marking everything stale makes every entry from before it stale, and later ones fresh", () => {
  const s = setup();
  s.cache.write("a", "x");
  s.clock.now += 1_000;
  s.cache.invalidateAll();
  assert.equal(s.cache.isFresh(s.cache.peek("a")), false);
  s.clock.now += 1_000;
  s.cache.write("b", "y");
  assert.equal(s.cache.isFresh(s.cache.peek("b")), true);
});

test("a request that started before everything was marked stale is still stale when it finishes", async () => {
  const s = setup();
  let open;
  s.fetches.hold = new Promise((resolve) => { open = resolve; });
  const loading = s.cache.load("a", s.fetch);
  await settle();
  s.clock.now += 500;
  s.cache.invalidateAll();
  s.clock.now += 500;
  open();
  await loading;
  assert.equal(s.cache.isFresh(s.cache.peek("a")), false);
});

// ---- changing and observing
test("a patch changes the value without changing how old it is, saves it and tells subscribers", async () => {
  const s = setup();
  s.cache.write("a", 1, 500);
  const heard = [];
  s.cache.subscribe((key) => heard.push(key));
  s.cache.patch("a", (value) => value + 1);
  assert.equal(s.cache.peek("a").value, 2);
  assert.equal(s.cache.peek("a").at, 500);
  await settle();
  assert.equal(s.device.stored("t:a").value, 2);
  assert.deepEqual(plain(heard), ["a"]);
});

test("a patch to an entry that is not held does nothing", () => {
  const s = setup();
  const heard = [];
  s.cache.subscribe((key) => heard.push(key));
  s.cache.patch("nope", (value) => value);
  assert.equal(heard.length, 0);
});

test("a subscriber hears every write, and none after it stops listening", () => {
  const s = setup();
  const heard = [];
  const stop = s.cache.subscribe((key) => heard.push(key));
  s.cache.write("a", 1);
  stop();
  s.cache.write("b", 2);
  assert.deepEqual(plain(heard), ["a"]);
});

test("the hook reads the held entry, or nothing for no key or an unknown one", () => {
  const s = setup();
  s.cache.write("a", "x");
  assert.equal(s.cache.useEntry("a").value, "x");
  assert.equal(s.cache.useEntry("zzz"), undefined);
  assert.equal(s.cache.useEntry(null), undefined);
});

test("signing out forgets everything in memory, and the marks", async () => {
  const s = setup();
  s.cache.write("a", "x");
  s.cache.invalidateAll();
  s.cache.forget();
  assert.deepEqual(plain(s.cache.keys()), []);
  assert.equal(s.cache.invalidatedAt(), 0);
});

test("caches with different names do not share saved copies", async () => {
  const device = memoryDeviceCache();
  const one = setup({ device, options: { name: "one" } });
  const two = setup({ device, options: { name: "two" } });
  one.cache.write("a", "from one");
  await settle();
  assert.equal(await two.cache.read("a"), null);
});


test("a forgotten request cannot restore private data or delete the next session's request", async () => {
  const s = setup();
  let finishOld, finishNew;
  const old = s.cache.load("a", () => new Promise((resolve) => { finishOld = resolve; }));
  const rejected = assert.rejects(old, { name: "AbortError" });
  s.cache.forget();
  const fresh = s.cache.load("a", () => new Promise((resolve) => { finishNew = resolve; }));
  finishOld("private old member");
  await rejected;
  assert.equal(s.cache.peek("a"), undefined);
  let extraFetches = 0;
  const shared = s.cache.load("a", async () => { extraFetches++; return "wrong"; });
  finishNew("new member");
  assert.equal(await fresh, "new member");
  assert.equal(await shared, "new member");
  assert.equal(extraFetches, 0);
  await settle();
  assert.equal(s.device.stored("t:a").value, "new member");
});

test("a late failure after forget does not back off the next session", async () => {
  const s = setup();
  let fail;
  const old = s.cache.load("a", () => new Promise((_resolve, reject) => { fail = reject; }));
  const rejected = assert.rejects(old, /offline/);
  s.cache.forget();
  fail(new Error("offline"));
  await rejected;
  s.cache.write("a", "new", 0);
  await s.cache.get("a", async () => "refreshed");
  await settle();
  assert.equal(s.cache.peek("a").value, "refreshed");
});


test("forget during the cached read boundary cannot return the previous member's value", async () => {
  const s = setup();
  s.cache.write("a", "private");
  const pending = s.cache.get("a", async () => "fresh");
  s.cache.forget();
  await assert.rejects(pending, { name: "AbortError" });
});

// ---- paint: the saved copy at once, then the network's
test("paint shows a saved copy from an earlier run at once, then the fresh answer", async () => {
  const device = memoryDeviceCache();
  const first = setup({ device });
  first.cache.write("a", "old");
  await settle();
  const second = setup({ device });
  second.clock.now = first.clock.now + 60_000;
  second.fetches.value = "new";
  const shown = [];
  await second.cache.paint("a", second.fetch, (value, fresh) => shown.push([value, fresh]));
  assert.deepEqual(plain(shown), [["old", false], ["new", true]]);
  assert.equal(second.fetches.count, 1);
});

test("paint leaves a fresh saved copy alone unless forced", async () => {
  const s = setup();
  s.cache.write("a", "kept");
  const shown = [];
  await s.cache.paint("a", s.fetch, (value, fresh) => shown.push([value, fresh]));
  assert.deepEqual(plain(shown), [["kept", false]]);
  assert.equal(s.fetches.count, 0);
  await s.cache.paint("a", s.fetch, (value, fresh) => shown.push([value, fresh]), { force: true });
  assert.deepEqual(plain(shown), [["kept", false], ["kept", false], ["v1", true]]);
  assert.equal(s.fetches.count, 1);
});

test("paint with nothing saved waits for the network, and a failure keeps what was shown", async () => {
  const s = setup();
  const shown = [];
  await s.cache.paint("a", s.fetch, (value, fresh) => shown.push([value, fresh]));
  assert.deepEqual(plain(shown), [["v1", true]]);
  s.clock.now += 60_000;
  s.fetches.fail = true;
  await assert.rejects(s.cache.paint("a", s.fetch, (value, fresh) => shown.push([value, fresh])), /offline/);
  assert.deepEqual(plain(shown), [["v1", true], ["v1", false]]);
  assert.equal(s.cache.peek("a").value, "v1");
});
