import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const output = ts.transpileModule(fs.readFileSync("src/data/recap-extras.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(output, { exports, Intl, Date });
const { computeRecapExtras, durationMinutes, episodesInRow, formatWatchTime } = exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

const titles = new Map([
  [1, { mal_id: 1, title: "Long Show", cover: "a.jpg", minutes: 24, type: "TV", year: 2026 }],
  [2, { mal_id: 2, title: "A Movie", cover: "b.jpg", minutes: 95, type: "Movie", year: 2004 }],
  [3, { mal_id: 3, title: "Old OVA", cover: null, minutes: 30, type: "OVA", year: 1998 }],
]);

test("episodes count every episode in a ranged diary row, and watch time uses each title's runtime", () => {
  assert.equal(episodesInRow({ mal_id: 1, watched_at: "", episode_from: 1, episode_number: 12 }), 12);
  assert.equal(episodesInRow({ mal_id: 1, watched_at: "", episode_from: null, episode_number: 5 }), 1);
  assert.equal(durationMinutes("1 hr 35 min"), 95);
  assert.equal(durationMinutes("24 min per ep"), 24);
  assert.equal(durationMinutes(null), 24);
  const extras = computeRecapExtras({
    year: 2026, timeZone: "UTC", titles, reviews: 2, rewatches: 1, events: [],
    episodes: [
      { mal_id: 1, watched_at: "2026-03-02T10:00:00Z", episode_from: 1, episode_number: 12 },
      { mal_id: 2, watched_at: "2026-03-03T10:00:00Z", episode_from: null, episode_number: 1 },
    ],
  });
  assert.equal(extras.episodes, 13);
  assert.equal(extras.minutes, 12 * 24 + 95);
  assert.equal(extras.titlesWatched, 2);
  assert.equal(formatWatchTime(extras.minutes), "6h 23m");
});

test("streaks, the busiest day, and the favorite weekday come from local days", () => {
  const extras = computeRecapExtras({
    year: 2026, timeZone: "UTC", titles, reviews: 0, rewatches: 0, events: [],
    episodes: [
      { mal_id: 1, watched_at: "2026-03-02T10:00:00Z", episode_from: null, episode_number: 1 },
      { mal_id: 1, watched_at: "2026-03-03T10:00:00Z", episode_from: 2, episode_number: 4 },
      { mal_id: 1, watched_at: "2026-03-04T10:00:00Z", episode_from: null, episode_number: 5 },
      { mal_id: 1, watched_at: "2026-03-10T10:00:00Z", episode_from: null, episode_number: 6 },
    ],
  });
  assert.equal(extras.longestStreak, 3);
  assert.deepEqual(plain(extras.busiestDay), { date: "2026-03-03", episodes: 3 });
  assert.equal(extras.activityByDay.reduce((sum, day) => sum + day.episodes, 0), extras.episodes);
  assert.equal(extras.favoriteWeekday, 1, "2026-03-03 is a Tuesday");
  assert.deepEqual(plain(extras.weekdays), [1, 4, 1, 0, 0, 0, 0]);
});

test("finishes, formats, new-this-year, decades, and the least favorite rating", () => {
  const extras = computeRecapExtras({
    year: 2026, timeZone: "UTC", titles, reviews: 0, rewatches: 0, episodes: [],
    events: [
      { mal_id: 2, event_type: "completed", new_score: null, created_at: "2026-02-01T00:00:00Z" },
      { mal_id: 1, event_type: "completed", new_score: null, created_at: "2026-05-01T00:00:00Z" },
      { mal_id: 3, event_type: "completed", new_score: null, created_at: "2026-04-01T00:00:00Z" },
      { mal_id: 1, event_type: "rated", new_score: 9, created_at: "2026-05-01T00:00:00Z" },
      { mal_id: 3, event_type: "rated", new_score: 6, created_at: "2026-04-01T00:00:00Z" },
      { mal_id: 3, event_type: "rating_updated", new_score: 4, created_at: "2026-04-05T00:00:00Z" },
    ],
  });
  assert.equal(extras.firstFinished.title, "A Movie");
  assert.equal(extras.lastFinished.title, "Long Show");
  assert.deepEqual(plain(extras.formats), [{ name: "Movie", count: 1 }, { name: "OVA", count: 1 }, { name: "TV", count: 1 }]);
  assert.equal(extras.newThisYear, 1);
  assert.equal(extras.finishedWithYear, 3);
  assert.deepEqual(plain(extras.decades.map((row) => row.name)), ["2020s", "2000s", "1990s"]);
  assert.equal(extras.lowestRated.title, "Old OVA");
  assert.equal(extras.lowestRated.score, 4, "the score the title ended the period on");
});

test("a single finish is both the first and the last recorded completion", () => {
  const extras = computeRecapExtras({ year: 2026, timeZone: "UTC", titles, reviews: 0, rewatches: 0, episodes: [],
    events: [{ mal_id: 1, event_type: "completed", new_score: null, created_at: "2026-05-31T12:00:00Z", watch_sequence: 1 }] });
  assert.deepEqual(plain(extras.firstFinished), plain(extras.lastFinished));
  assert.equal(extras.lastFinished.watchSequence, 1);
});

test("first and last finishes preserve distinct watches of the same anime", () => {
  const extras = computeRecapExtras({ year: 2026, timeZone: "UTC", titles, reviews: 0, rewatches: 1, episodes: [],
    events: [
      { mal_id: 1, event_type: "completed", new_score: null, created_at: "2026-05-31T12:00:00Z", watch_sequence: 2 },
      { mal_id: 1, event_type: "completed", new_score: null, created_at: "2026-05-31T12:00:00Z", watch_sequence: 1 },
    ] });
  assert.equal(extras.firstFinished.watchSequence, 1);
  assert.equal(extras.lastFinished.watchSequence, 2);
  assert.equal(extras.formats[0].count, 1, "title breakdowns still count the anime once");
});
