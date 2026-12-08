import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const exports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/design/rating-grid-window.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const { ratingTierLayouts, ratingGridRange, ratingTierAt, ratingScrollOffset } = exports;

test("edge auto-scroll cannot move the virtual window past the actual content bounds", () => {
  assert.equal(ratingScrollOffset(990, 1, 1800, 800), 1000);
  assert.equal(ratingScrollOffset(1000, 1, 1800, 800), 1000);
  assert.equal(ratingScrollOffset(10, -1, 1800, 800), 0);
  assert.equal(ratingScrollOffset(0, 1, 400, 800), 0);
});

test("windowed rows keep full extent and bounded mount counts at every scroll depth", () => {
  const tiers = ratingTierLayouts([{ score: 10, count: 3000 }], 4, 80, false, {}, 0);
  const tier = tiers[0], pitch = 80 / 0.7 + 6;
  assert.equal(tier.rows, 750);
  assert.equal(tier.gridHeight, 750 * pitch - 6);
  for (let offset = 0; offset < tier.height; offset += 317) {
    const range = ratingGridRange(tier.rows, pitch, tier.gridTop, offset, 800);
    assert.ok(range.end - range.start <= 14);
    assert.ok(range.start >= 0 && range.end <= 750);
    const visible = Math.max(0, Math.floor((offset - tier.gridTop) / pitch));
    if (visible < 750) assert.ok(visible >= range.start && visible < range.end);
  }
});

test("drop targets include empty tiers and use containment in very tall tiers", () => {
  const layouts = ratingTierLayouts([{ score: 10, count: 3000 }, { score: 9, count: 0 }, { score: 8, count: 4 }], 4, 80, true, {}, 40);
  assert.equal(ratingTierAt(layouts, 200, 300), 10);
  const empty = layouts[1];
  assert.equal(empty.height, 78);
  assert.equal(ratingTierAt(layouts, 200, 200 + empty.top + 20), 9);
  assert.equal(ratingTierAt(layouts, -50_000, -50_000 + layouts[2].top + 30), 8);
});

test("rotation and measured large-text headers change geometry without losing titles", () => {
  const narrow = ratingTierLayouts([{ score: 10, count: 11 }, { score: 8, count: 1 }], 3, 80, false, { 10: 68 }, 0);
  const wide = ratingTierLayouts([{ score: 10, count: 11 }, { score: 8, count: 1 }], 6, 80, false, {}, 0);
  assert.equal(narrow[0].rows, 4);
  assert.equal(wide[0].rows, 2);
  assert.equal(narrow[0].gridTop, 76);
  assert.ok(narrow[1].top > wide[1].top);
});
