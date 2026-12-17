import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const scores = loadModule("src/data/score-format.ts");
const { ratingTiers, placementRows, smartPlacement } = loadModule("src/data/placement.ts", {
  "./score-format": scores, "./media-words": loadModule("src/data/media-words.ts"),
});
const target = { id: 99, genres: ["Drama"] };
const item = (score, id = score) => ({ id, score, genres: [], title: "Title " + id });
const group = (items, format = "POINT_10") => ratingTiers(items, target, false, format);
const answer = (result, choice) => ({ score: result.score, id: result.pivot.id, choice });

test("ladder collapses snapped ratings, omits the target, manga and unrated titles", () => {
  const tiers = group([item(8.1, 1), item(7.9, 2), item(9, 99), { ...item(5), kind: "manga" }, item(null, 4)]);
  assert.equal(tiers.length, 1);
  const rows = placementRows(tiers, 8);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].titles.length, 2);
  assert.equal(rows[0].score, 8);
});

test("ladder borrows spare rows near both ends and updates as the slider moves", () => {
  const tiers = group(Array.from({ length: 10 }, (_, i) => item(i + 1)));
  const values = draft => Array.from(placementRows(tiers, draft), row => row.score);
  assert.deepEqual(values(1), [9,8,7,6,5,4,3,2,1]);
  assert.deepEqual(values(10), [10,9,8,7,6,5,4,3,2]);
  assert.deepEqual(values(5.5), [9,8,7,6,5.5,5,4,3,2]);
});

test("ties do not overweight a score, skipping changes the opponent without casting a vote", () => {
  const tiers = group([item(4), ...Array.from({ length: 50 }, (_, i) => item(8, 20 + i)),
    item(6), { ...item(6, 12), genres: ["Drama"] }]);
  const run = answers => smartPlacement(tiers, target, answers, "POINT_10");
  const initial = run([]);
  assert.equal(initial.pivot.id, 12);
  const skip = answer(initial, "skip");
  assert.equal(run([skip]).pivot.id, 6);
  assert.equal(run([answer(initial, "tie")]).score, 6);
  const win = answer(initial, "higher");
  assert.equal(run([win]).score, 8);
  assert.equal(run([win, answer(run([win]), "lower")]).score, 7);
  assert.equal(run([]).pivot.id, initial.pivot.id);
});

test("every scale resolves adjacent marks explicitly and clamps at both extremes", () => {
  for (const format of scores.SCORE_FORMATS) {
    const { min, max, step } = scores.scoreScale(format);
    const tiers = group([item(min), item(min + step)], format);
    const run = answers => smartPlacement(tiers, target, answers, format);
    const win = answer(run([]), "higher");
    assert.equal(run([win, answer(run([win]), "lower")]).kind, "adjacent");
    assert.equal(run([answer(run([]), "lower")]).score, min);
    const top = group([item(max)], format);
    const first = smartPlacement(top, target, [], format);
    assert.equal(smartPlacement(top, target, [answer(first, "higher")], format).score, max);
    assert.equal(smartPlacement(top, target, [answer(first, "skip")], format).kind, "empty");
  }
});
