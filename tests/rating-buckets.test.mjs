import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/rating-buckets.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(source, { exports, Number, Math, String });
const { bucketIndexForScore, bucketIndexForScoreIn, bucketIndexAtX, formatBucketScore, bucketSummary, RATING_BUCKET_COUNT } = exports;

test("a score maps to its quarter-point bar", () => {
  assert.equal(bucketIndexForScore(1), 0);
  assert.equal(bucketIndexForScore(8.5), 30);
  assert.equal(bucketIndexForScore(10), RATING_BUCKET_COUNT - 1);
});

test("no rating, or one out of range, has no bar", () => {
  assert.equal(bucketIndexForScore(null), null);
  assert.equal(bucketIndexForScore(undefined), null);
  assert.equal(bucketIndexForScore(0), null);
  assert.equal(bucketIndexForScore(11), null);
});

test("a touch maps to the bar under it, and stays on the chart at the edges", () => {
  assert.equal(bucketIndexAtX(0, 370), 0);
  assert.equal(bucketIndexAtX(15, 370), 1);
  assert.equal(bucketIndexAtX(369, 370), 36);
  assert.equal(bucketIndexAtX(-40, 370), 0);
  assert.equal(bucketIndexAtX(900, 370), 36);
});

test("a chart that has not been measured yet has no bar to touch", () => {
  assert.equal(bucketIndexAtX(10, 0), null);
});

test("scores read without trailing zeros", () => {
  assert.equal(formatBucketScore(8), "8");
  assert.equal(formatBucketScore(8.5), "8.5");
  assert.equal(formatBucketScore(8.25), "8.25");
});

test("a bar's summary gives its count and share", () => {
  assert.equal(bucketSummary(14, 200), "14 ratings \u00b7 7%");
  assert.equal(bucketSummary(1, 4), "1 rating \u00b7 25%");
  assert.equal(bucketSummary(0, 200), "0 ratings \u00b7 0%");
  assert.equal(bucketSummary(1, 5000), "1 rating \u00b7 <1%");
});

test("a score finds its bar on a quarter-point chart and on a half-point one", () => {
  assert.equal(bucketIndexForScoreIn(8.5, 37), bucketIndexForScore(8.5));
  assert.equal(bucketIndexForScoreIn(8.3, 37), bucketIndexForScore(8.3));
  assert.equal(bucketIndexForScoreIn(1, 19), 0);
  assert.equal(bucketIndexForScoreIn(10, 19), 18);
  assert.equal(bucketIndexForScoreIn(8.5, 19), 15);
  assert.equal(bucketIndexForScoreIn(8.25, 19), 15, "between two half-point bars goes to the nearer, as the server bins it");
  assert.equal(bucketIndexForScoreIn(8.2, 19), 14);
  assert.equal(bucketIndexForScoreIn(null, 19), null);
  assert.equal(bucketIndexForScoreIn(11, 19), null);
  assert.equal(bucketIndexForScoreIn(5, 1), null);
});
