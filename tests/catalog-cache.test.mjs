import test from "node:test";
import assert from "node:assert/strict";
import { loadCatalogCache, memoryCatalogFile } from "./helpers/catalog-cache.mjs";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const rows = (count, from = 1) => Array.from({ length: count }, (_, index) => ({ mal_id: from + index, title: `Title ${from + index}` }));
const ids = (list) => list.map((row) => row.mal_id);

// A clock and a download counter, so the tests choose when time passes and see every request.
function setup(options = {}) {
  const device = options.device ?? memoryDeviceCache();
  const files = options.files ?? memoryCatalogFile();
  const cache = loadCatalogCache(device, files);
  const clock = { now: options.start ?? 1_000_000_000_000 };
  const downloads = { count: 0, result: options.result ?? rows(3), fail: false, release: null, knowns: [] };
  const download = async (known) => {
    downloads.count++;
    downloads.knowns.push(known);
    if (downloads.release) await downloads.release;
    if (downloads.fail) throw new Error("offline");
    return downloads.result;
  };
  const get = (signal, force = false) => cache.sharedCatalog(download, signal, () => clock.now, force);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { cache, device, files, clock, downloads, get, settle };
}

test("with nothing held or saved, the catalog is downloaded and saved as a file", async () => {
  const s = setup();
  assert.deepEqual(ids(await s.get()), [1, 2, 3]);
  assert.equal(s.downloads.count, 1);
  const saved = await s.cache.readSavedCatalog();
  assert.deepEqual(ids(saved.rows), [1, 2, 3]);
  assert.equal(saved.at, s.clock.now);
});

test("a catalog under an hour old is returned as it is, with no download", async () => {
  const s = setup();
  await s.get();
  s.clock.now += 59 * 60_000;
  await s.get();
  assert.equal(s.downloads.count, 1);
});

test("a manual refresh bypasses a fresh copy and returns the downloaded rows", async () => {
  const s = setup();
  await s.get();
  s.downloads.result = rows(4);
  assert.deepEqual(ids(await s.get(undefined, true)), [1, 2, 3, 4]);
  assert.equal(s.downloads.count, 2);
});

test("callers asking together share one download", async () => {
  const s = setup();
  let open;
  s.downloads.release = new Promise((resolve) => { open = resolve; });
  const all = [s.get(), s.get(), s.get()];
  await s.settle();
  open();
  const results = await Promise.all(all);
  assert.equal(s.downloads.count, 1);
  assert.equal(results[0], results[2]);
});

test("a launch paints from the copy saved on the device and refreshes it behind", async () => {
  const files = memoryCatalogFile();
  const first = setup({ files, result: rows(2) });
  await first.get();
  const launch = setup({ files, start: first.clock.now + 2 * HOUR, result: rows(4) });
  const shown = await launch.get();
  assert.deepEqual(ids(shown), [1, 2], "the saved copy, at once");
  await launch.settle(); await launch.settle();
  assert.equal(launch.downloads.count, 1, "refreshed behind");
  assert.deepEqual(ids(await launch.get()), [1, 2, 3, 4], "the next caller gets the newer one");
});

test("a saved copy under an hour old is shown and not refreshed at all", async () => {
  const files = memoryCatalogFile();
  const first = setup({ files });
  await first.get();
  const launch = setup({ files, start: first.clock.now + 10 * 60_000 });
  await launch.get(); await launch.settle();
  assert.equal(launch.downloads.count, 0);
});

test("a saved copy over a week old is not shown: the download is waited for", async () => {
  const files = memoryCatalogFile();
  const first = setup({ files, result: rows(2) });
  await first.get();
  const launch = setup({ files, start: first.clock.now + 8 * DAY, result: rows(5) });
  assert.deepEqual(ids(await launch.get()), [1, 2, 3, 4, 5]);
  assert.equal(launch.downloads.count, 1);
});

test("a failed refresh behind a shown copy is quiet, and the network is left alone for a minute", async () => {
  const files = memoryCatalogFile();
  const first = setup({ files });
  await first.get();
  const launch = setup({ files, start: first.clock.now + 2 * HOUR });
  launch.downloads.fail = true;
  assert.deepEqual(ids(await launch.get()), [1, 2, 3]);
  await launch.settle(); await launch.settle();
  assert.equal(launch.downloads.count, 1);
  launch.clock.now += 30_000;
  await launch.get(); await launch.settle();
  assert.equal(launch.downloads.count, 1, "not asked again within a minute");
  launch.clock.now += 40_000;
  await launch.get(); await launch.settle(); await launch.settle();
  assert.equal(launch.downloads.count, 2, "asked again after it");
});

test("with no copy at all, a failed download is an error for the caller", async () => {
  const s = setup();
  s.downloads.fail = true;
  await assert.rejects(() => s.get(), /offline/);
});

test("a caller that gives up stops waiting, but the download goes on for the others", async () => {
  const s = setup();
  let open;
  s.downloads.release = new Promise((resolve) => { open = resolve; });
  const controller = new AbortController();
  const quitter = s.get(controller.signal);
  const stayer = s.get();
  await s.settle();
  controller.abort();
  await assert.rejects(() => quitter, (cause) => cause.name === "AbortError");
  open();
  assert.deepEqual(ids(await stayer), [1, 2, 3]);
  assert.equal(s.downloads.count, 1);
});

test("a caller whose signal is already aborted is rejected without waiting", async () => {
  const s = setup();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => s.get(controller.signal), (cause) => cause.name === "AbortError");
});

test("the catalog is saved to the file store, with the time of the download", async () => {
  const s = setup();
  await s.get();
  await s.settle(); await s.settle();
  assert.equal(s.files.state.writes, 1);
  assert.equal(s.files.state.saved.at, s.clock.now);
  assert.deepEqual(s.files.state.saved.rows.map((row) => row.mal_id), [1, 2, 3]);
});

test("a failed file write is not an error for the caller, and the catalog is still returned", async () => {
  const s = setup();
  s.files.state.fail = true;
  assert.deepEqual(ids(await s.get()), [1, 2, 3]);
  await s.settle(); await s.settle();
  assert.equal(s.files.state.saved, null);
});

test("nothing is saved at the file store when nothing was downloaded", async () => {
  const s = setup();
  s.cache.resetCatalogMemory();
  assert.equal(s.files.state.writes, 0);
  assert.equal(await s.cache.readSavedCatalog(), null);
});

// The catalog used to be saved in AsyncStorage as parts; once the file is written those are removed, to give the space back.
const legacy = (parts) => {
  const entries = { "catalog:v1:meta": { at: 1, parts, rows: parts * 10 } };
  for (let index = 0; index < parts; index++) entries[`catalog:v1:${index}`] = [{ mal_id: index }];
  return memoryDeviceCache(entries);
};

test("once the file is written, the old AsyncStorage parts are removed", async () => {
  const device = legacy(3);
  const s = setup({ device });
  await s.get();
  await s.settle(); await s.settle(); await s.settle();
  assert.deepEqual([...device.store.keys()], []);
  assert.equal(s.files.state.oldFileRemoved, 1, "the one-file layout before this one is removed too");
});

test("the old parts are kept if the file could not be written, so nothing is lost", async () => {
  const device = legacy(2);
  const files = memoryCatalogFile();
  files.state.fail = true;
  const s = setup({ device, files });
  await s.get();
  await s.settle(); await s.settle(); await s.settle();
  assert.equal(device.store.size, 3);
  assert.equal(files.state.oldFileRemoved, 0);
});

test("the old parts are removed once per launch, however many times the catalog is saved", async () => {
  const device = legacy(1);
  const reads = [];
  const watching = { ...device, readDeviceCache: async (key) => { reads.push(key); return device.readDeviceCache(key); } };
  const s = setup({ device: watching });
  await s.get();
  s.clock.now += 2 * HOUR;
  await s.get();
  await s.settle(); await s.settle(); await s.settle(); await s.settle();
  assert.equal(reads.filter((key) => key === "catalog:v1:meta").length, 1);
});

test("with no old parts there is nothing to remove", async () => {
  const device = memoryDeviceCache();
  const s = setup({ device });
  await s.get();
  await s.settle(); await s.settle(); await s.settle();
  assert.deepEqual([...device.store.keys()], []);
});

test("a download that answers with an ETag has it saved with the rows", async () => {
  const s = setup({ result: { rows: rows(2), etag: '"v1"' } });
  assert.deepEqual(ids(await s.get()), [1, 2]);
  assert.equal((await s.cache.readSavedCatalog()).etag, '"v1"');
});

test("the first download is told nothing is held", async () => {
  const s = setup({ result: { rows: rows(2), etag: '"v1"' } });
  await s.get();
  assert.deepEqual(s.downloads.knowns, [null]);
});

test("a refresh is told the ETag of the copy held", async () => {
  const s = setup({ result: { rows: rows(2), etag: '"v1"' } });
  await s.get();
  s.clock.now += 2 * HOUR;
  s.downloads.result = "not-modified";
  await s.get(); await s.settle();
  assert.deepEqual(JSON.parse(JSON.stringify(s.downloads.knowns)), [null, { etag: '"v1"' }]);
});

test("a refresh of a copy with no ETag is told nothing is known, so it is downloaded in full", async () => {
  const s = setup({ result: rows(2) });
  await s.get();
  s.clock.now += 2 * HOUR;
  await s.get(); await s.settle();
  assert.deepEqual(s.downloads.knowns, [null, null]);
});

test("not modified keeps the rows and makes them fresh again", async () => {
  const s = setup({ result: { rows: rows(2), etag: '"v1"' } });
  await s.get();
  s.clock.now += 2 * HOUR;
  s.downloads.result = "not-modified";
  assert.deepEqual(ids(await s.get()), [1, 2]);
  await s.settle();
  const before = s.downloads.count;
  s.clock.now += 59 * 60_000;
  assert.deepEqual(ids(await s.get()), [1, 2]);
  assert.equal(s.downloads.count, before, "fresh for another hour, no new request");
});

test("not modified rewrites only the meta, so the rows file is not written again", async () => {
  const s = setup({ result: { rows: rows(2), etag: '"v1"' } });
  await s.get(); await s.settle();
  const writes = s.files.state.writes;
  s.clock.now += 2 * HOUR;
  s.downloads.result = "not-modified";
  await s.get(); await s.settle();
  assert.equal(s.files.state.writes, writes);
  assert.equal(s.files.state.metaWrites, 1);
  const saved = await s.cache.readSavedCatalog();
  assert.equal(saved.at, s.clock.now);
  assert.equal(saved.etag, '"v1"');
});

test("a launch holding a saved copy with an ETag asks with it and keeps the saved rows on not modified", async () => {
  const files = memoryCatalogFile();
  const first = setup({ files, result: { rows: rows(3), etag: '"v1"' } });
  await first.get(); await first.settle();
  const launch = setup({ files, start: first.clock.now + 2 * HOUR, result: "not-modified" });
  assert.deepEqual(ids(await launch.get()), [1, 2, 3]);
  await launch.settle(); await launch.settle();
  assert.deepEqual(JSON.parse(JSON.stringify(launch.downloads.knowns)), [{ etag: '"v1"' }]);
  assert.equal(files.state.writes, 1, "the rows were never rewritten");
  assert.equal(files.state.metaWrites, 1);
});

test("a changed answer replaces the rows and the ETag", async () => {
  const s = setup({ result: { rows: rows(2), etag: '"v1"' } });
  await s.get();
  s.clock.now += 2 * HOUR;
  s.downloads.result = { rows: rows(4), etag: '"v2"' };
  await s.get(); await s.settle();
  assert.deepEqual(ids(await s.get()), [1, 2, 3, 4]);
  assert.equal((await s.cache.readSavedCatalog()).etag, '"v2"');
});

test("not modified with no copy held is an error, not an empty catalog", async () => {
  const s = setup({ result: "not-modified" });
  await assert.rejects(() => s.get());
});

test("a changed answer with no ETag after one with an ETag drops the old ETag", async () => {
  const s = setup({ result: { rows: rows(2), etag: '"v1"' } });
  await s.get();
  s.clock.now += 2 * HOUR;
  s.downloads.result = rows(3);
  await s.get(); await s.settle();
  assert.equal((await s.cache.readSavedCatalog()).etag, null);
});
