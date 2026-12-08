import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const insights = loadModule("src/data/recap-insights.ts", { "./auth": { db: null }, "./covers": { pickCover: () => null } });
const plain = (value) => JSON.parse(JSON.stringify(value));
const rated = (mal_id, score) => ({ mal_id, title: `Anime ${mal_id}`, cover_image: null, score });
const community = (entries) => new Map(entries.map(([id, score, raters = 50]) => [id, { score, raters }]));

test("hidden gems and hot takes are ratings a point or more from the community's, biggest gap first, with enough raters", () => {
  const { gems, takes } = insights.ratingTakes(
    [rated(1, 8.75), rated(2, 9.75), rated(3, 2), rated(4, 7.5), rated(5, 9.5), rated(6, 3.75)],
    community([[1, 4.42], [2, 7.41], [3, 7.28], [4, 7.1], [5, 6, 4], [6, 8.61]]));
  assert.deepEqual(plain(gems).map((row) => [row.mal_id, Number(row.difference.toFixed(2))]), [[1, 4.33], [2, 2.34]]);
  assert.deepEqual(plain(takes).map((row) => row.mal_id), [3, 6]);
  assert.equal(takes[0].community, 7.28);
});

test("the scorecard ranks the period's titles by community score and counts the ones watched", () => {
  const titles = Array.from({ length: 25 }, (_, index) => ({ mal_id: index + 1, title: `Anime ${index + 1}`, cover_image: null }));
  const scores = community(titles.map((title) => [title.mal_id, 9 - title.mal_id / 10, title.mal_id === 2 ? 3 : 20]));
  const library = new Map([[1, { status: "completed", score: 8 }], [5, { status: "watching", score: null }], [7, { status: "plan", score: null }],
    [24, { status: "completed", score: 9.5 }]]);
  const card = insights.scorecard(titles, scores, library);
  assert.equal(card.top.length, 10);
  assert.equal(card.top[0].mal_id, 1);
  assert.ok(!card.top.some((title) => title.mal_id === 2), "too few raters");
  assert.equal(card.watched, 2);
  assert.deepEqual(plain(card.favorite), { title: "Anime 24", score: 9.5, rank: 23 });
  assert.equal(insights.scorecard(titles.slice(0, 3), scores, library), null);
});

test("the closest friend rated at least three shared shows nearest; loved-together shows need both at 8.5 or more", () => {
  const mine = [rated(1, 9), rated(2, 8.5), rated(3, 6), rated(4, 9.5)];
  const people = new Map([["a", { username: "aya", avatarUrl: null }], ["b", { username: "ben", avatarUrl: null }], ["c", { username: "cy", avatarUrl: null }]]);
  const theirs = [
    { user_id: "a", mal_id: 1, score: 8.5 }, { user_id: "a", mal_id: 2, score: 8.5 }, { user_id: "a", mal_id: 3, score: 6.5 },
    { user_id: "b", mal_id: 1, score: 5 }, { user_id: "b", mal_id: 2, score: 9 }, { user_id: "b", mal_id: 3, score: 9 },
    { user_id: "c", mal_id: 4, score: 9.5 }, { user_id: "c", mal_id: 1, score: 9 },
  ];
  const { closest, sharedFavorites } = insights.friendTaste(mine, theirs, people);
  assert.deepEqual(plain(closest), { userId: "a", username: "aya", avatarUrl: null, shared: 3, apart: 1 / 3 });
  assert.deepEqual(plain(sharedFavorites).map((row) => [row.mal_id, row.friends.map((friend) => friend.username)]), [[1, ["aya", "cy"]], [2, ["aya", "ben"]], [4, ["cy"]]]);
  assert.equal(insights.friendTaste(mine, theirs.filter((row) => row.user_id === "c"), people).closest, null);
});

test("milestones are the fastest dated finish and the longest show finished", () => {
  const finish = (mal_id, start, end, episodes) => ({ mal_id, start, finish: end, episodes, title: `Anime ${mal_id}`, cover_image: null });
  const marks = insights.milestones([finish(1, "2026-09-21", "2026-09-24", 25), finish(2, "2026-01-01", "2026-03-01", 220), finish(3, null, "2026-05-01", 500), finish(4, "2026-02-01", "2026-02-01", 3)]);
  assert.deepEqual(plain(marks), [
    { key: "fastest", mal_id: 1, title: "Anime 1", value: "4 days", detail: "25 episodes" },
    { key: "longest", mal_id: 3, title: "Anime 3", value: "500 eps", detail: "Longest show finished" },
  ]);
  assert.deepEqual(plain(insights.milestones([finish(1, "2026-09-21", "2026-09-24", 25)])).map((mark) => mark.key), ["fastest"]);
  assert.deepEqual(insights.milestones([]).length, 0);
});

test("the scorecard names a favourite only when it was rated 7 or higher", () => {
  const titles = Array.from({ length: 6 }, (_, index) => ({ mal_id: index + 1, title: `Anime ${index + 1}`, cover_image: null }));
  const scores = community(titles.map((title) => [title.mal_id, 8 - title.mal_id / 10]));
  assert.equal(insights.scorecard(titles, scores, new Map([[3, { status: "completed", score: 3.75 }]])).favorite, null);
  assert.equal(insights.scorecard(titles, scores, new Map([[3, { status: "completed", score: 7 }]])).favorite.rank, 3);
});
