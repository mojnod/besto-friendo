import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const load = (path, modules = {}) => {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { exports, require: (name) => modules[name], Date, Intl });
  return exports;
};
const extras = load("src/data/recap-extras.ts");
const { recapStory } = load("src/data/recap-story.ts", { "./recap-extras": extras });
function recap(overrides = {}) {
  return {
    year: 2026, season: null, period_start: "2026-01-01T00:00:00Z", period_end: "2027-01-01T00:00:00Z",
    started: 0, completed: 0, dropped: 0, episode_logs: 0, ratings_logged: 0, genres: [], studios: [],
    extras: { episodes: 0, minutes: 0, favoriteWeekday: null }, ...overrides,
  };
}

test("a recap with rated titles and no episode history does not invent episodes", () => {
  const story = recapStory(recap({ ratings_logged: 6 }), new Date("2026-10-15"));
  assert.equal(story.hasActivity, true);
  assert.equal(story.lead.value, "6");
  assert.equal(story.lead.label, "rated titles");
  assert.match(story.shareText, /0 episodes/);
  assert.equal(story.favoriteDay, null);
});

test("an ongoing period is marked so far, with exact start and exclusive end boundaries", () => {
  const data = recap({ season: "fall" });
  assert.equal(recapStory(data, new Date("2025-12-31T23:59:59Z")).inProgress, false);
  assert.equal(recapStory(data, new Date(data.period_start)).inProgress, true);
  assert.equal(recapStory(data, new Date(data.period_end)).inProgress, false);
  assert.equal(recapStory(data).period, "Fall 2026");
  assert.match(recapStory(data, new Date("2026-10-15")).shareText, /so far/);
});

test("genre and studio highlights use the greatest counts without mutating server rows", () => {
  const data = recap({ genres: [{ name: "Drama", count: 2 }, { name: "Action", count: 5 }], studios: [{ name: "B", count: 1 }, { name: "A", count: 4 }] });
  const before = JSON.stringify(data);
  const story = recapStory(data);
  assert.equal(story.tasteHeadline, "Action");
  assert.equal(story.studios[0].name, "A");
  assert.equal(JSON.stringify(data), before);
});

test("imported episodes can make a recap even when there are no diary rows", () => {
  const story = recapStory(recap({ extras: { episodes: 24, minutes: 576, favoriteWeekday: null } }));
  assert.equal(story.hasActivity, true);
  assert.equal(story.lead.value, "24");
  assert.equal(story.favoriteDay, null);
  assert.match(story.shareText, /estimated watch time/);
});

test("sparse and empty history produces no invented favorite day or genre", () => {
  const empty = recapStory(recap());
  assert.equal(empty.hasActivity, false);
  assert.equal(empty.favoriteDay, null);
  assert.equal(empty.genres.length, 0);
  assert.equal(empty.tasteHeadline, "Genres");
  const started = recapStory(recap({ started: 2 }));
  assert.equal(started.hasActivity, true);
  assert.equal(started.lead.value, "2");
  assert.match(started.lead.label, /titles started/);
  assert.equal(recapStory(recap({ extras: { episodes: 1, minutes: 24, favoriteWeekday: 6 } })).favoriteDay, "Sunday");
});
