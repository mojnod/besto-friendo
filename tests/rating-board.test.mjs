import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const mediaWords = loadModule("src/data/media-words.ts");
const scoreFormat = loadModule("src/data/score-format.ts", { react: { useSyncExternalStore: (_subscribe, get) => get() } });
const { groupRatingBoard, neighbourTier, ratingRowAt, UNRATED_TIER } = loadModule("src/data/rating-board.ts", { "./media-words": mediaWords, "./score-format": scoreFormat });

let nextId = 0;
const title = (name, score, extra = {}) => ({
  id: ++nextId, title: name, subtitle: "", episodes: 12, watched: 12, score, community: 7, color: "#000", motif: "", description: "",
  season: "Spring", genres: [], status: "completed", ...extra,
});
const rowOf = (board, score) => board.find((tier) => tier.score === score);
const names = (board, score) => [...(rowOf(board, score)?.items ?? [])].map((anime) => anime.title);
const rowsOf = (board) => [...board].map(({ score, label }) => [score, label]);

const tenths = (from, to) => Array.from({ length: Math.round((from - to) * 10) + 1 }, (_, index) => Number((from - index / 10).toFixed(1)));

test("every rating the format can hold has a row, even empty, followed by Not rated", () => {
  const expected = {
    POINT_100: tenths(10, 0.1).map((tier) => [tier, String(Math.round(tier * 10))]),
    POINT_10_DECIMAL: tenths(10, 1).map((tier) => [tier, tier.toFixed(1)]),
    POINT_10: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((tier) => [tier, String(tier)]),
    POINT_5: [[10, "5★"], [8, "4★"], [6, "3★"], [4, "2★"], [2, "1★"]],
    POINT_3: [[8.5, "🙂"], [6, "😐"], [3.5, "🙁"]],
  };
  for (const [format, tiers] of Object.entries(expected)) {
    const board = groupRatingBoard([], "anime", format);
    assert.deepEqual(rowsOf(board), [...tiers, [UNRATED_TIER, "Not rated"]], format);
    assert.ok(board.every((tier) => tier.items.length === 0), format);
  }
});

test("each title sits in its exact rating's row, so a drop gives exactly that rating", () => {
  const library = [title("Eighty-seven", 8.7), title("Another 8.7", 8.7), title("Ninety-one", 9.1), title("Ten", 10), title("Eight", 8), title("Low", 1.2), title("Quarter", 9.75)];
  const decimal = groupRatingBoard(library, "anime", "POINT_10_DECIMAL");
  assert.equal(decimal.length, 92);
  assert.deepEqual(rowsOf(decimal).slice(0, 4), [[10, "10.0"], [9.9, "9.9"], [9.8, "9.8"], [9.7, "9.7"]]);
  // An old quarter-point rating snaps to its format's nearest value.
  assert.deepEqual(names(decimal, 9.8), ["Quarter"]);
  assert.deepEqual(names(decimal, 8.7), ["Another 8.7", "Eighty-seven"]);
  assert.deepEqual(names(decimal, 8), ["Eight"]);
  assert.deepEqual(names(decimal, 9.1), ["Ninety-one"]);
  assert.deepEqual(names(decimal, 1.2), ["Low"]);
  const hundred = groupRatingBoard(library, "anime", "POINT_100");
  assert.equal(hundred.length, 101);
  assert.equal(rowOf(hundred, 8.7).label, "87");
  assert.deepEqual(names(hundred, 8.7), ["Another 8.7", "Eighty-seven"]);
  // Coarse formats snap ratings onto their own values: no extra rows.
  const stars = groupRatingBoard(library, "anime", "POINT_5");
  assert.equal(stars.length, 6);
  assert.deepEqual(names(stars, 10), ["Ninety-one", "Quarter", "Ten"]);
  assert.deepEqual(names(stars, 8), ["Another 8.7", "Eight", "Eighty-seven"]);
  assert.deepEqual(names(stars, 2), ["Low"]);
  const smileys = groupRatingBoard(library, "anime", "POINT_3");
  assert.equal(smileys.length, 4);
  assert.deepEqual(names(smileys, 8.5), ["Another 8.7", "Eight", "Eighty-seven", "Ninety-one", "Quarter", "Ten"]);
  assert.deepEqual(names(smileys, 3.5), ["Low"]);
});

test("Not rated holds finished or started unrated titles, never planned, untouched or unreleased ones", () => {
  const library = [
    title("Completed", null),
    title("Dropped", 0, { status: "dropped" }),
    title("On hold", null, { status: "on_hold" }),
    title("Watching started", null, { status: "watching", watched: 3 }),
    title("Watching not started", null, { status: "watching", watched: 0 }),
    title("Planned", null, { status: "planned", watched: 0 }),
    title("No status", null, { status: null, watched: 0 }),
    title("Unreleased", null, { status: "completed", unreleased: true }),
    title("Unreleased rated", 8, { unreleased: true }),
    title("Rated planned", 7.5, { status: "planned" }),
  ];
  const board = groupRatingBoard(library, "anime", "POINT_10_DECIMAL");
  assert.deepEqual(names(board, UNRATED_TIER), ["Completed", "Dropped", "On hold", "Watching started"]);
  // A rating puts a title on the board whatever its status, but an unreleased title never shows.
  assert.deepEqual(names(board, 7.5), ["Rated planned"]);
  assert.deepEqual(names(board, 8), []);
  const all = board.flatMap((tier) => tier.items.map((anime) => anime.title));
  for (const absent of ["Watching not started", "Planned", "No status", "Unreleased", "Unreleased rated"]) assert.ok(!all.includes(absent), absent);
});

test("pending ratings move a title at once, including onto and off the Not rated row", () => {
  const moving = title("Moving", 8.7);
  const clearing = title("Clearing", 6.2);
  const planned = title("Planned", null, { status: "planned", watched: 0 });
  const staying = title("Staying", 8.1);
  const library = [moving, clearing, planned, staying];
  const pending = new Map([[moving.id, 5], [clearing.id, null], [planned.id, 9]]);
  const board = groupRatingBoard(library, "anime", "POINT_10_DECIMAL", pending);
  assert.deepEqual(names(board, 8.1), ["Staying"]);
  assert.deepEqual(names(board, 8.7), []);
  assert.deepEqual(names(board, 5), ["Moving"]);
  assert.equal(rowOf(board, 5).items[0].score, 5);
  assert.deepEqual(names(board, 6.2), []);
  assert.deepEqual(names(board, UNRATED_TIER), ["Clearing"]);
  assert.equal(rowOf(board, UNRATED_TIER).items[0].score, null);
  // A planned title dropped on a row shows there while its rating saves.
  assert.deepEqual(names(board, 9), ["Planned"]);
  // A planned title with its rating being cleared still shows (in Not rated) until the save settles.
  const cleared = groupRatingBoard([planned], "anime", "POINT_10_DECIMAL", new Map([[planned.id, null]]));
  assert.deepEqual(names(cleared, UNRATED_TIER), ["Planned"]);
  // The library itself is untouched.
  assert.equal(moving.score, 8.7);
  assert.equal(clearing.score, 6.2);
});

test("within a row: by title, then id", () => {
  const a = title("Bravo", 8.2);
  const b = title("Alpha", 8.2);
  const d = title("Alpha", 8.2);
  const e = title("Zulu", null);
  const f = title("Echo", null, { status: "dropped" });
  const board = groupRatingBoard([a, b, d, e, f], "anime", "POINT_10_DECIMAL");
  assert.deepEqual([...rowOf(board, 8.2).items].map((anime) => anime.id), [b.id, d.id, a.id]);
  assert.deepEqual(names(board, UNRATED_TIER), ["Echo", "Zulu"]);
});

test("only the requested kind is grouped; titles without a kind count as anime", () => {
  const library = [
    title("Anime default", 8, { kind: undefined }),
    title("Anime explicit", 8, { kind: "anime" }),
    title("Manga", 8.2, { kind: "manga" }),
    title("Manga unrated", null, { kind: "manga", status: "completed" }),
  ];
  const anime = groupRatingBoard(library, "anime", "POINT_10_DECIMAL");
  assert.deepEqual(names(anime, 8), ["Anime default", "Anime explicit"]);
  assert.deepEqual(names(anime, 8.2), []);
  assert.deepEqual(names(anime, UNRATED_TIER), []);
  const manga = groupRatingBoard(library, "manga", "POINT_10_DECIMAL");
  assert.deepEqual(names(manga, 8.2), ["Manga"]);
  assert.deepEqual(names(manga, UNRATED_TIER), ["Manga unrated"]);
});

test("neighbourTier steps one row up or down and stops at either end", () => {
  const board = groupRatingBoard([], "anime", "POINT_5");
  assert.equal(neighbourTier(board, 8, -1), 10);
  assert.equal(neighbourTier(board, 8, 1), 6);
  assert.equal(neighbourTier(board, 10, -1), null);
  assert.equal(neighbourTier(board, 2, 1), UNRATED_TIER);
  assert.equal(neighbourTier(board, UNRATED_TIER, -1), 2);
  assert.equal(neighbourTier(board, UNRATED_TIER, 1), null);
  assert.equal(neighbourTier(board, 7, 1), null);
  const decimal = groupRatingBoard([], "anime", "POINT_10_DECIMAL");
  assert.equal(neighbourTier(decimal, 9, 1), 8.9);
  assert.equal(neighbourTier(decimal, 8.7, -1), 8.8);
  assert.equal(neighbourTier(decimal, 1, 1), UNRATED_TIER);
});

test("ratingRowAt finds the row under a point among rows of different heights, clamped to the list", () => {
  // A full row (0-100), two thin ones (100-140, 140-180), then a full one from 180.
  const starts = [0, 100, 140, 180];
  assert.equal(ratingRowAt(0, starts), 0);
  assert.equal(ratingRowAt(99, starts), 0);
  assert.equal(ratingRowAt(100, starts), 1);
  assert.equal(ratingRowAt(139, starts), 1);
  assert.equal(ratingRowAt(140, starts), 2);
  assert.equal(ratingRowAt(250, starts), 3);
  assert.equal(ratingRowAt(-40, starts), 0);
  assert.equal(ratingRowAt(10_000, starts), 3);
  assert.equal(ratingRowAt(50, []), -1);
});
