import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const gems = loadModule("src/data/hidden-gems.ts");
const { filterBrowseItems } = loadModule("src/data/discovery.ts", { "./hidden-gems": gems });
const chart = loadModule("src/data/rating-filters.ts");
const browse = loadModule("src/data/browse.ts");
const defaults = browse.defaultBrowseFilters();

test("Search combines list membership with all direct prequels", () => {
  const list = [{ id: 1, status: "completed" }, { id: 2, status: "planned" }];
  const items = [...list, { id: 3, prequels: [1] }, { id: 4, prequels: [1, 2] }];
  const ids = (filter, sequels = "Any") => filterBrowseItems(items, list, { ...defaults, list: filter, sequels }).map(item => item.id);
  assert.deepEqual(ids("Completed"), [1]);
  assert.deepEqual(ids("Not completed"), [2, 3, 4]);
  assert.deepEqual(ids("Not on my list", "Require completed prequel"), [3]);
});

test("Hidden Gems uses community scores in Search and personal scores in Analytics", () => {
  const filters = { ...defaults, sort: "Hidden Gems" };
  const variables = browse.browseVariables(filters, 1);
  assert.equal(variables.popularity_lesser, 50001);
  assert.equal(variables.averageScore_greater, 69);
  const items = [{ id: 1, community: 9, score: 10, popularity: 40000 }, { id: 2, community: 8, score: 5, popularity: 1000 }];
  assert.equal(filterBrowseItems(items, [], filters)[0].id, 2);
  const personal = gems.hiddenGems(items, { minCount: 1 }).gems;
  assert.equal(personal.length, 1);
  assert.equal(personal[0].anime.id, 1);
});

test("rating filters intersect across release year, genre, status and format", () => {
  const title = { year: 2020, score: 8, genres: ["Action", "Drama"], status: "completed", type: "TV" };
  const filters = { ...chart.NO_RATING_FILTERS, genre: "Drama", year: "2020", status: "completed", format: "TV" };
  assert.equal(chart.ratingFilterOptions([title]).year[0], "2020");
  assert.ok(chart.matchesRatingFilters(title, filters));
  assert.ok(!chart.matchesRatingFilters({ ...title, year: 2021 }, filters));
});
