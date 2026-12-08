import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load() {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync("src/design/countdown-arc.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  // The raw SVG instead of a data URI, so the drawing can be read back.
  vm.runInNewContext(code, { exports, Math, Number, Date, Map, require: () => ({ svgUri: (svg) => svg }) });
  return exports;
}
const HOUR = 3600000;
const now = Date.parse("2026-10-11T12:00:00Z");
const at = (hours) => new Date(now + hours * HOUR).toISOString();

test("the arc starts 12 hours out and closes at airtime", () => {
  const { countdownProgress } = load();
  assert.equal(countdownProgress(at(13), now), 0);
  assert.equal(countdownProgress(at(12), now), 0);
  assert.equal(countdownProgress(at(9), now), 0.25);
  assert.equal(countdownProgress(at(6), now), 0.5);
  assert.equal(countdownProgress(at(0), now), 1);
  assert.equal(countdownProgress(at(-1), now), 1);
});

test("no airtime, an unreadable one, or no clock yet draws no arc", () => {
  const { countdownProgress } = load();
  assert.equal(countdownProgress(null, now), 0);
  assert.equal(countdownProgress("soon", now), 0);
  assert.equal(countdownProgress(at(3), 0), 0);
});

test("the arc runs clockwise from 12 o'clock", () => {
  const { countdownArcSource } = load();
  assert.ok(!countdownArcSource(0, "gold", "grey").includes("<path"));
  // A quarter ends at 3 o'clock (73, 37); half at 6 o'clock with the small-arc flag; past half uses the large arc.
  assert.match(countdownArcSource(0.25, "gold", "grey"), /M 37 1 A 36 36 0 0 1 73\.000 37\.000/);
  assert.match(countdownArcSource(0.5, "gold", "grey"), /A 36 36 0 0 1 37\.000 73\.000/);
  assert.match(countdownArcSource(0.75, "gold", "grey"), /A 36 36 0 1 1 1\.000 37\.000/);
  const full = countdownArcSource(1, "gold", "grey");
  assert.ok(!full.includes("<path"));
  assert.equal((full.match(/<circle/g) || []).length, 2);
  assert.match(full, /stroke="gold"/);
});
