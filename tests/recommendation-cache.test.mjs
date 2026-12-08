import test from "node:test";
import assert from "node:assert/strict";
import { loadRecommendationCache, memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

const HOUR = 60 * 60 * 1000;
const pick = (id) => ({ anime: { id, title: `Show ${id}` }, reason: "r", reasons: ["r"], confidence: null, personalized: true });
const now = 1_800_000_000_000;

test("a list is served for three hours, then asked for again", () => {
  const { recommendationsFresh } = loadRecommendationCache();
  const items = [pick(1)];
  assert.equal(recommendationsFresh({ at: now - 10 * 60 * 1000, items }, now), true);
  assert.equal(recommendationsFresh({ at: now - 3 * HOUR + 1, items }, now), true);
  assert.equal(recommendationsFresh({ at: now - 3 * HOUR, items }, now), false);
  assert.equal(recommendationsFresh({ at: now - 5 * HOUR, items }, now), false);
});

test("an empty list is only trusted for ten minutes, since the member may have rated more", () => {
  const { recommendationsFresh } = loadRecommendationCache();
  assert.equal(recommendationsFresh({ at: now - 9 * 60 * 1000, items: [] }, now), true);
  assert.equal(recommendationsFresh({ at: now - 11 * 60 * 1000, items: [] }, now), false);
});

test("a clock set back never makes an old list look fresh", () => {
  const { recommendationsFresh } = loadRecommendationCache();
  assert.equal(recommendationsFresh({ at: now + HOUR, items: [pick(1)] }, now), false);
});

test("a list stored before the time was kept still paints, and is stale", () => {
  const { parseRecommendationsEntry, recommendationsFresh } = loadRecommendationCache();
  const entry = parseRecommendationsEntry([pick(1), pick(2)]);
  assert.equal(entry.items.length, 2);
  assert.equal(entry.at, 0);
  assert.equal(recommendationsFresh(entry, now), false);
});

test("anything that is not a stored list is ignored", () => {
  const { parseRecommendationsEntry } = loadRecommendationCache();
  for (const junk of [null, undefined, "x", 7, {}, { at: 5 }, { items: [] }, { at: "5", items: [] }, { at: Number.NaN, items: [] }]) {
    assert.equal(parseRecommendationsEntry(junk), null, JSON.stringify(junk));
  }
  assert.deepEqual(JSON.parse(JSON.stringify(parseRecommendationsEntry({ at: 5, items: [pick(1)] }))), { at: 5, items: [pick(1)] });
});

test("a list is stored with its time under the key it has always used", async () => {
  const device = memoryDeviceCache();
  const { writeRecommendationsEntry, readRecommendationsEntry } = loadRecommendationCache(device);
  writeRecommendationsEntry("u1", [pick(1)], 1234);
  assert.deepEqual(device.stored("recommendations:v2:u1"), { at: 1234, items: [pick(1)] });
  const read = await readRecommendationsEntry("u1");
  assert.equal(read.at, 1234);
  assert.equal(read.items[0].anime.id, 1);
  assert.equal(await readRecommendationsEntry("someone-else"), null);
});

test("marking a list stale keeps its picks for painting and makes the next visit ask again", async () => {
  const device = memoryDeviceCache({ "recommendations:v2:u1": { at: now, items: [pick(1)] } });
  const { markRecommendationsStale, readRecommendationsEntry, recommendationsFresh } = loadRecommendationCache(device);
  await markRecommendationsStale("u1");
  const entry = await readRecommendationsEntry("u1");
  assert.equal(entry.at, 0);
  assert.equal(entry.items.length, 1);
  assert.equal(recommendationsFresh(entry, now), false);
});

test("marking stale does nothing when there is no list, and never throws", async () => {
  const empty = memoryDeviceCache();
  await loadRecommendationCache(empty).markRecommendationsStale("u1");
  assert.equal(empty.store.size, 0);
  const broken = { readDeviceCache: async () => { throw new Error("storage unavailable"); }, writeDeviceCache: () => { throw new Error("storage unavailable"); } };
  await assert.doesNotReject(() => loadRecommendationCache(broken).markRecommendationsStale("u1"));
});
