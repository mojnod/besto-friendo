import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const { HEAT_ROWS, HEAT_LEVEL_ALPHA, heatCellSize, heatCellAt, heatDayLabel, heatLevel, heatReadout } = loadModule("src/data/heat-grid.ts");

test("squares share the width with a gap between each pair", () => {
  assert.equal(heatCellSize(100, 10, 2), 8.2, "(100 - 9 gaps of 2) / 10");
  assert.equal(heatCellSize(0, 10, 2), 0, "nothing is measured yet");
  assert.equal(heatCellSize(100, 0, 2), 0);
});

test("a touch resolves to column * 7 + row, with the gap and the edges counting as the nearest square", () => {
  // 4 columns in 40px with 2px gaps: 8.5px squares, 10.5px pitch.
  assert.equal(heatCellAt(1, 1, 40, 4, 2), 0, "top left");
  assert.equal(heatCellAt(9, 1, 40, 4, 2), 0, "the gap just after the first square");
  assert.equal(heatCellAt(11, 1, 40, 4, 2), 7, "the second column, first row");
  assert.equal(heatCellAt(11, 22, 40, 4, 2), 7 + 2, "the second column, third row");
  assert.equal(heatCellAt(500, 500, 40, 4, 2), 3 * HEAT_ROWS + 6, "past the corner is the corner");
  assert.equal(heatCellAt(-5, -5, 40, 4, 2), 0);
});

test("there is no square to pick before the grid has a width or when the touch is not a number", () => {
  assert.equal(heatCellAt(5, 5, 0, 4, 2), null);
  assert.equal(heatCellAt(NaN, 5, 40, 4, 2), null);
});

test("a day key reads as that calendar day, and anything else is left as it came", () => {
  assert.equal(heatDayLabel("2026-03-02", "en-US"), "Mon, Mar 2");
  assert.equal(heatDayLabel("2024-02-29", "en-US"), "Thu, Feb 29");
  assert.equal(heatDayLabel("not a day"), "not a day");
});

test("the readout says what was counted, singular for one, and 'No activity' for none", () => {
  assert.equal(heatReadout("Mon, Mar 2", 12, "point"), "Mon, Mar 2 · 12 points");
  assert.equal(heatReadout("Mon, Mar 2", 1, "event"), "Mon, Mar 2 · 1 event");
  assert.equal(heatReadout("Mon, Mar 2", 0, "point"), "Mon, Mar 2 · No activity");
  assert.equal(heatReadout("Mon, Mar 2", 1200, "point"), "Mon, Mar 2 · 1,200 points");
});

test("a day's shade steps up with the points AniList counted", () => {
  assert.deepEqual([0, -1, 1, 2, 3, 7, 8, 40].map(heatLevel), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.equal(HEAT_LEVEL_ALPHA.length, 4);
  assert.equal(HEAT_LEVEL_ALPHA[3], 1, "the busiest days are the full accent");
});
