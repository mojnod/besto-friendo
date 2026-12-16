import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const reactMock = { useSyncExternalStore: (_subscribe, get) => get() };
const load = () => loadModule("src/data/score-format.ts", { react: reactMock });
const {
  snapScore, displayScore, scoreToRaw, scoreTiers, tierOf, tierLabel, scoreForTier,
  setActiveScoreFormat, getActiveScoreFormat, subscribeScoreFormat, useScoreFormat, DEFAULT_SCORE_FORMAT,
} = load();

/** Arrays built inside the vm context have another realm's prototype; compare them as plain host arrays. */
const list = (value) => [...value];

test("no rating (null, 0, negative, NaN) snaps to null and saves as raw 0 in every format", () => {
  for (const format of ["POINT_100", "POINT_10_DECIMAL", "POINT_10", "POINT_5", "POINT_3"]) {
    for (const empty of [null, undefined, 0, -3, Number.NaN]) {
      assert.equal(snapScore(empty, format), null, `${format} ${empty}`);
      assert.equal(scoreToRaw(empty, format), 0, `${format} ${empty}`);
    }
    assert.equal(snapScore(14, format) <= 10, true, `${format} caps at 10`);
  }
});

test("POINT_100 keeps one decimal of the internal scale and reads as a whole number out of 100", () => {
  assert.equal(snapScore(8.74, "POINT_100"), 8.7);
  assert.equal(snapScore(0.02, "POINT_100"), 0.1);
  assert.equal(snapScore(12, "POINT_100"), 10);
  assert.equal(displayScore(8.7, "POINT_100"), "87");
  assert.equal(displayScore(10, "POINT_100"), "100");
  assert.equal(scoreToRaw(8.7, "POINT_100"), 87);
  assert.equal(scoreToRaw(0.1, "POINT_100"), 1);
  assert.equal(scoreToRaw(10, "POINT_100"), 100);
});

test("POINT_10_DECIMAL snaps to tenths and always shows one decimal", () => {
  assert.equal(snapScore(8.46, "POINT_10_DECIMAL"), 8.5);
  assert.equal(snapScore(8.44, "POINT_10_DECIMAL"), 8.4);
  assert.equal(displayScore(8, "POINT_10_DECIMAL"), "8.0");
  assert.equal(displayScore(8.5, "POINT_10_DECIMAL"), "8.5");
  assert.equal(scoreToRaw(8.5, "POINT_10_DECIMAL"), 85);
  assert.equal(scoreToRaw(8.46, "POINT_10_DECIMAL"), 85);
});

test("POINT_10 rounds to whole numbers with a floor of 1", () => {
  assert.equal(snapScore(8.5, "POINT_10"), 9);
  assert.equal(snapScore(8.4, "POINT_10"), 8);
  assert.equal(snapScore(0.3, "POINT_10"), 1);
  assert.equal(displayScore(8.4, "POINT_10"), "8");
  assert.equal(scoreToRaw(8.4, "POINT_10"), 80);
  assert.equal(scoreToRaw(9.6, "POINT_10"), 100);
});

test("POINT_5 snaps to whole stars (two internal points each) and saves stars * 20", () => {
  assert.equal(snapScore(8, "POINT_5"), 8);
  assert.equal(snapScore(7, "POINT_5"), 8);
  assert.equal(snapScore(6.9, "POINT_5"), 6);
  assert.equal(snapScore(0.5, "POINT_5"), 2);
  assert.equal(displayScore(8, "POINT_5"), "4★");
  assert.equal(displayScore(10, "POINT_5"), "5★");
  assert.equal(displayScore(0.5, "POINT_5"), "1★");
  assert.equal(scoreToRaw(8, "POINT_5"), 80);
  assert.equal(scoreToRaw(10, "POINT_5"), 100);
  assert.equal(scoreToRaw(2, "POINT_5"), 20);
  assert.equal(scoreToRaw(4, "POINT_5"), 40);
});

test("POINT_3 follows AniList's smiley cut-offs (35 and 60) and saves 35/60/85", () => {
  assert.equal(snapScore(1, "POINT_3"), 3.5);
  assert.equal(snapScore(3.5, "POINT_3"), 3.5);
  assert.equal(snapScore(3.6, "POINT_3"), 6);
  assert.equal(snapScore(6, "POINT_3"), 6);
  assert.equal(snapScore(6.1, "POINT_3"), 8.5);
  assert.equal(snapScore(10, "POINT_3"), 8.5);
  assert.deepEqual([3.5, 6, 8.5].map((score) => scoreToRaw(score, "POINT_3")), [35, 60, 85]);
  assert.deepEqual([2, 5, 9].map((score) => scoreToRaw(score, "POINT_3")), [35, 60, 85]);
  assert.deepEqual([3.5, 6, 8.5].map((score) => displayScore(score, "POINT_3")), ["🙁", "😐", "🙂"]);
});

test("scoreTiers lists each format's rating-board rows best first", () => {
  assert.deepEqual(list(scoreTiers("POINT_100")), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(list(scoreTiers("POINT_10_DECIMAL")), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(list(scoreTiers("POINT_10")), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(list(scoreTiers("POINT_5")), [10, 8, 6, 4, 2]);
  assert.deepEqual(list(scoreTiers("POINT_3")), [8.5, 6, 3.5]);
});

test("tierOf puts a rating in its whole-number, star or smiley row", () => {
  assert.equal(tierOf(8.7, "POINT_100"), 8);
  assert.equal(tierOf(10, "POINT_100"), 10);
  assert.equal(tierOf(0.1, "POINT_100"), 1);
  assert.equal(tierOf(8.9, "POINT_10_DECIMAL"), 8);
  assert.equal(tierOf(9, "POINT_10_DECIMAL"), 9);
  assert.equal(tierOf(8.6, "POINT_10"), 9);
  assert.equal(tierOf(7, "POINT_5"), 8);
  assert.equal(tierOf(3, "POINT_5"), 4);
  assert.equal(tierOf(7, "POINT_3"), 8.5);
  assert.equal(tierOf(5, "POINT_3"), 6);
  assert.equal(tierOf(2, "POINT_3"), 3.5);
  // Every tier a format lists is its own tier.
  for (const format of ["POINT_100", "POINT_10_DECIMAL", "POINT_10", "POINT_5", "POINT_3"]) {
    for (const tier of scoreTiers(format)) assert.equal(tierOf(tier, format), tier, `${format} ${tier}`);
  }
});

test("tierLabel heads each row in the format's own words", () => {
  assert.equal(tierLabel(8, "POINT_100"), "80s");
  assert.equal(tierLabel(10, "POINT_100"), "100");
  assert.equal(tierLabel(8, "POINT_10_DECIMAL"), "8.0–8.9");
  assert.equal(tierLabel(10, "POINT_10_DECIMAL"), "10");
  assert.equal(tierLabel(8, "POINT_10"), "8");
  assert.equal(tierLabel(8, "POINT_5"), "4★");
  assert.equal(tierLabel(8.5, "POINT_3"), "🙂");
  assert.equal(tierLabel(3.5, "POINT_3"), "🙁");
});

test("scoreForTier keeps a decimal rating in its own row and rounds it when moved to another", () => {
  assert.equal(scoreForTier(8, 8.7, "POINT_10_DECIMAL"), 8.7);
  assert.equal(scoreForTier(7, 8.7, "POINT_10_DECIMAL"), 7);
  assert.equal(scoreForTier(9, 8.7, "POINT_10_DECIMAL"), 9);
  assert.equal(scoreForTier(8, null, "POINT_10_DECIMAL"), 8);
  assert.equal(scoreForTier(8, 8.74, "POINT_100"), 8.7);
  assert.equal(scoreForTier(6, 8.74, "POINT_100"), 6);
  assert.equal(scoreForTier(8, 8.4, "POINT_10"), 8);
  assert.equal(scoreForTier(9, 8.4, "POINT_10"), 9);
  assert.equal(scoreForTier(8, 7, "POINT_5"), 8);
  assert.equal(scoreForTier(6, 8, "POINT_5"), 6);
  assert.equal(scoreForTier(8.5, 7, "POINT_3"), 8.5);
});

test("the active format defaults to 10 Point Decimal, follows valid choices and falls back on invalid ones", () => {
  const module = load();
  assert.equal(module.DEFAULT_SCORE_FORMAT, "POINT_10_DECIMAL");
  assert.equal(module.getActiveScoreFormat(), "POINT_10_DECIMAL");
  const heard = [];
  const stop = module.subscribeScoreFormat(() => heard.push(module.getActiveScoreFormat()));

  module.setActiveScoreFormat("POINT_5");
  assert.equal(module.getActiveScoreFormat(), "POINT_5");
  // Defaults follow the active format.
  assert.equal(module.displayScore(8), "4★");
  assert.equal(module.scoreToRaw(7), 80);
  assert.equal(module.useScoreFormat(), "POINT_5");

  module.setActiveScoreFormat("POINT_5");
  module.setActiveScoreFormat("POINT_7");
  assert.equal(module.getActiveScoreFormat(), "POINT_10_DECIMAL");
  module.setActiveScoreFormat("POINT_3");
  module.setActiveScoreFormat(null);
  assert.equal(module.getActiveScoreFormat(), "POINT_10_DECIMAL");
  module.setActiveScoreFormat("POINT_100");
  module.setActiveScoreFormat(undefined);
  assert.equal(module.getActiveScoreFormat(), DEFAULT_SCORE_FORMAT);
  module.setActiveScoreFormat(42);
  assert.equal(module.getActiveScoreFormat(), "POINT_10_DECIMAL");

  // A listener hears each real change once; a repeat of the current format is silent.
  assert.deepEqual(heard, ["POINT_5", "POINT_10_DECIMAL", "POINT_3", "POINT_10_DECIMAL", "POINT_100", "POINT_10_DECIMAL"]);
  stop();
  module.setActiveScoreFormat("POINT_10");
  assert.equal(heard.length, 6);
});

test("the shared module's helpers use the default format when none is given", () => {
  assert.equal(getActiveScoreFormat(), "POINT_10_DECIMAL");
  assert.equal(displayScore(8), "8.0");
  assert.equal(useScoreFormat(), "POINT_10_DECIMAL");
  setActiveScoreFormat("POINT_10_DECIMAL");
  assert.equal(typeof subscribeScoreFormat(() => undefined), "function");
});
