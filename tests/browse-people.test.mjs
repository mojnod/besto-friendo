import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const browse = loadModule("src/data/browse.ts");
const people = loadModule("src/data/anilist/people.ts");
const detail = loadModule("src/data/anime-detail.ts", { "./youtube": loadModule("src/data/youtube.ts") });
const plain = (value) => JSON.parse(JSON.stringify(value));

test("browse sends only the filters that are set, with AniList's enum values", () => {
  const filters = { ...browse.defaultBrowseFilters("anime"), sort: "Score", format: "TV Short", genre: "Action", year: "2023", season: "Fall", country: "Japan" };
  assert.deepEqual(plain(browse.browseVariables(filters, 2)), {
    page: 2, type: "ANIME", sort: ["SCORE_DESC"], format: "TV_SHORT", genre: "Action", seasonYear: 2023, season: "FALL", countryOfOrigin: "JP", averageScore_greater: 1,
  });
  assert.equal(browse.activeFilterCount(filters), 6);
});

test("a year without a season, and manga, filter on the start date", () => {
  const manga = { ...browse.defaultBrowseFilters("manga"), year: "2020", season: "Fall", search: " solo ", source: "Web Novel" };
  assert.deepEqual(plain(browse.browseVariables(manga, 1)), {
    page: 1, type: "MANGA", sort: ["SEARCH_MATCH", "POPULARITY_DESC"], search: "solo", startDate_greater: 20200000, startDate_lesser: 20210000, source: "WEB_NOVEL",
  });
});

test("credits keep main studios first and name voice actors", () => {
  const credits = plain(people.mapCredits({
    characters: { edges: [{ role: "MAIN", node: { id: 1, name: { full: "Power" }, image: { medium: "p.png" } }, voiceActors: [{ id: 9, name: { full: "Fairouz Ai" } }] }] },
    staff: { edges: [{ role: "Director", node: { id: 5, name: { full: "Ryuu Nakayama" } } }] },
    studioCredits: { edges: [{ isMain: false, node: { id: 2, name: "Shueisha" } }, { isMain: true, node: { id: 569, name: "MAPPA", isAnimationStudio: true } }] },
  }));
  assert.deepEqual(credits.cast, [{ role: "Main", character: { id: 1, name: "Power", image: "p.png" }, voiceActor: { id: 9, name: "Fairouz Ai", image: null } }]);
  assert.deepEqual(credits.studios.map((studio) => studio.name), ["MAPPA", "Shueisha"]);
});

test("staff facts read like AniList's", () => {
  assert.equal(people.fuzzyDayLabel({ year: 1989, month: 2, day: 25 }), "Feb 25, 1989");
  assert.equal(people.fuzzyDayLabel({ year: null, month: 7, day: 4 }), "Jul 4");
  assert.equal(people.fuzzyDayLabel({ year: null, month: null, day: null }), null);
});

test("title stats: rankings, status order, trailer link and activity", () => {
  assert.deepEqual(plain(detail.rankingsFrom([
    { rank: 101, type: "RATED", allTime: true, season: null, year: null, context: "highest rated all time" },
    { rank: 3, type: "POPULAR", allTime: false, season: "FALL", year: 2018, context: "most popular" },
  ])).map((ranking) => ranking.label), ["#101 Highest Rated All Time", "#3 Most Popular Fall 2018"]);
  assert.deepEqual(plain(detail.statusCountsFrom({ statusDistribution: [{ status: "DROPPED", amount: 1 }, { status: "CURRENT", amount: 5 }, { status: "PLANNING", amount: 0 }] })),
    [{ status: "CURRENT", count: 5 }, { status: "DROPPED", count: 1 }]);
  assert.deepEqual(plain(detail.trailerFrom({ id: "abc", site: "youtube", thumbnail: null })),
    { site: "youtube", id: "abc", url: "https://www.youtube.com/watch?v=abc", thumbnail: "https://i.ytimg.com/vi/abc/hqdefault.jpg" });
  assert.deepEqual(plain(detail.activityFrom({ nodes: [{ date: 20, trending: 2 }, { date: 10, trending: 1 }] })), [{ at: 10000, count: 1 }, { at: 20000, count: 2 }]);
});
