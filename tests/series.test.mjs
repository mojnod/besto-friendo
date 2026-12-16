import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const taxonomy = loadModule("src/data/besto-type/taxonomy.ts");
const engine = loadModule("src/data/besto-type/engine.ts", { "./taxonomy": taxonomy });
const mediaWords = loadModule("src/data/media-words.ts");
const { seriesKeys, seriesScore, groupSeries } = loadModule("src/data/series.ts", {
  react: {}, "./anilist/client": {}, "./keyed-cache": {}, "./media-words": mediaWords, "./besto-type/engine": engine,
});

const title = (id, name, extra = {}) => ({
  id, title: name, subtitle: "", episodes: 12, watched: 12, score: null, community: 7, color: "#000", motif: "", description: "",
  season: "Spring", genres: [], status: "completed", ...extra,
});
const sameSeries = (keys, a, b) => keys.get(a) === keys.get(b);

test("prequel/sequel relations join seasons whatever their names", () => {
  const titles = [title(1, "Shingeki no Kyojin"), title(2, "Attack on Titan Final Season"), title(3, "Unrelated Show")];
  const keys = seriesKeys(titles, new Map([[1, [2]], [2, [1]], [3, []]]));
  assert.ok(sameSeries(keys, 1, 2));
  assert.ok(!sameSeries(keys, 1, 3));
  assert.equal(keys.get(1), "anime:s1");
  assert.equal(keys.get(3), "anime:s3");
});

test("relations join seasons through a season the member has not listed", () => {
  // Seasons 1 and 3 are listed; season 2 (id 50) is not, but both relate to it.
  const titles = [title(30, "Mob Psycho 100 III"), title(10, "Mob Psycho 100")];
  const keys = seriesKeys(titles, new Map([[10, [50]], [30, [50]]]));
  assert.ok(sameSeries(keys, 10, 30));
  assert.equal(keys.get(10), keys.get(30));
  assert.match(keys.get(10), /^anime:s\d+$/);
});

test("without relations, names that match once season words are dropped join", () => {
  const titles = [title(5, "Attack on Titan Season 2"), title(4, "Attack on Titan"), title(6, "Attack on Titan Season 3 Part 2"), title(7, "Fruits Basket")];
  const keys = seriesKeys(titles);
  assert.ok(sameSeries(keys, 4, 5));
  assert.ok(sameSeries(keys, 4, 6));
  assert.ok(!sameSeries(keys, 4, 7));
  // The series is named after its lowest id.
  assert.equal(keys.get(5), "anime:s4");
});

test("names are only matched for titles whose relations are not known yet", () => {
  const titles = [title(1, "Attack on Titan"), title(2, "Attack on Titan Season 2")];
  // AniList says title 1 has no prequel or sequel: its name no longer joins it to anything.
  const keys = seriesKeys(titles, new Map([[1, []]]));
  assert.ok(!sameSeries(keys, 1, 2));
});

test("very short names do not join unrelated shows", () => {
  const titles = [title(1, "Re:Zero"), title(2, "Re:Creators"), title(3, "Re:Zero Season 2")];
  const keys = seriesKeys(titles);
  assert.ok(!sameSeries(keys, 1, 2));
  assert.ok(!sameSeries(keys, 1, 3));
  assert.equal(new Set(keys.values()).size, 3);
});

test("anime and manga never join, by name or by relation", () => {
  const titles = [title(1, "Attack on Titan"), title(2, "Attack on Titan", { kind: "manga" }), title(3, "Attack on Titan Season 2", { kind: "manga" })];
  const byName = seriesKeys(titles);
  assert.ok(!sameSeries(byName, 1, 2));
  assert.ok(sameSeries(byName, 2, 3));
  assert.match(byName.get(2), /^manga:/);
  assert.match(byName.get(1), /^anime:/);
  const byRelation = seriesKeys([title(1, "One"), title(2, "Two", { kind: "manga" })], new Map([[1, [2]], [2, [1]]]));
  assert.ok(!sameSeries(byRelation, 1, 2));
});

test("seriesScore averages the rated seasons to one decimal, null when none is rated", () => {
  assert.equal(seriesScore([{ score: 8 }, { score: 9 }, { score: null }, { score: 0 }]), 8.5);
  assert.equal(seriesScore([{ score: 7 }, { score: 8 }, { score: 8 }]), 7.7);
  assert.equal(seriesScore([{ score: 6.4 }]), 6.4);
  assert.equal(seriesScore([{ score: null }, { score: 0 }]), null);
  assert.equal(seriesScore([]), null);
});

test("groupSeries leads with the season being watched and carries the overall score and best status", () => {
  const s1 = title(1, "Show", { year: 2013, score: 8, status: "completed" });
  const s2 = title(2, "Show Season 2", { year: 2017, score: 9, status: "watching" });
  const s3 = title(3, "Show Season 3", { year: 2019, score: null, status: "planned" });
  const keys = new Map([[1, "anime:s1"], [2, "anime:s1"], [3, "anime:s1"]]);
  const [group] = groupSeries([s3, s1, s2], keys);
  assert.equal(group.key, "anime:s1");
  assert.equal(group.lead.id, 2);
  assert.equal(group.lead.score, 8.5);
  assert.equal(group.lead.status, "watching");
  assert.equal(group.score, 8.5);
  assert.deepEqual([...group.seasons].map((season) => season.id), [2, 1, 3]);
  // The season itself keeps its own rating.
  assert.equal(s2.score, 9);
});

test("without a season being watched the earliest leads, with the best status of any season", () => {
  const first = title(11, "Old", { year: 2010, score: 6, status: "dropped" });
  const later = title(12, "Old 2", { year: 2012, score: 7, status: "completed" });
  const undated = title(13, "Old OVA", { score: 9, status: "on_hold" });
  const [group] = groupSeries([undated, later, first], new Map([[11, "s"], [12, "s"], [13, "s"]]));
  assert.equal(group.lead.id, 11);
  assert.equal(group.lead.status, "completed");
  assert.equal(group.lead.score, 7.3);
  assert.deepEqual([...group.seasons].map((season) => season.id), [13, 12, 11]);
});

test("seasons with equal scores rank by year then id", () => {
  const a = title(3, "A", { year: 2015, score: 8 });
  const b = title(2, "B", { year: 2012, score: 8 });
  const c = title(1, "C", { year: 2015, score: 8 });
  const [group] = groupSeries([a, b, c], new Map([[1, "k"], [2, "k"], [3, "k"]]));
  assert.deepEqual([...group.seasons].map((season) => season.id), [2, 1, 3]);
});

test("groups follow the order their first season appears in; a lone title is its own series, unchanged", () => {
  const lone = title(7, "Lone", { score: 7, status: "planned" });
  const a1 = title(1, "A", { year: 2001, score: 6 });
  const a2 = title(2, "A 2", { year: 2002, score: 8 });
  const unkeyed = title(9, "Unkeyed");
  const groups = groupSeries([a2, lone, a1, unkeyed], new Map([[1, "anime:s1"], [2, "anime:s1"], [7, "anime:s7"]]));
  assert.deepEqual([...groups].map((group) => group.key), ["anime:s1", "anime:s7", "id:9"]);
  assert.equal(groups[1].lead, lone);
  assert.equal(groups[1].score, 7);
  assert.equal(groups[2].score, null);
  assert.equal(groups[0].lead.id, 1);
  assert.equal(groups[0].lead.score, 7);
});

test("seriesKeys and groupSeries together turn a library into series", () => {
  const library = [title(1, "Attack on Titan", { year: 2013, score: 9 }), title(2, "Attack on Titan Season 2", { year: 2017, score: 8 }), title(3, "Re:Zero", { year: 2016, score: 7 })];
  const groups = groupSeries(library, seriesKeys(library));
  assert.equal(groups.length, 2);
  assert.equal(groups[0].lead.id, 1);
  assert.equal(groups[0].score, 8.5);
  assert.equal(groups[1].seasons.length, 1);
});
