import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/design/sheet-release.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(source, { exports, Number, Math });
const { sheetReleaseAction, sheetDragOffset, isSheetDrag, SHEET_DISMISS_DISTANCE } = exports;

test("a sheet pulled far enough closes, however slowly", () => {
  assert.equal(sheetReleaseAction(SHEET_DISMISS_DISTANCE, 0), "dismiss");
  assert.equal(sheetReleaseAction(400, 0.1), "dismiss");
});

test("a short pull settles back", () => {
  assert.equal(sheetReleaseAction(40, 0.2), "restore");
  assert.equal(sheetReleaseAction(0, 0), "restore");
});

test("a quick flick closes without the full distance", () => {
  assert.equal(sheetReleaseAction(50, 1.4), "dismiss");
});

test("a fast twitch with almost no travel does not close", () => {
  assert.equal(sheetReleaseAction(8, 2), "restore");
});

test("an upward release or a bad number settles back", () => {
  assert.equal(sheetReleaseAction(-200, -2), "restore");
  assert.equal(sheetReleaseAction(NaN, 1), "restore");
});

test("the sheet follows the finger down and never rises above its resting place", () => {
  assert.equal(sheetDragOffset(120), 120);
  assert.equal(sheetDragOffset(-60), 0);
  assert.equal(sheetDragOffset(NaN), 0);
});

test("only a downward drag counts; taps, sideways swipes and upward scrolls do not", () => {
  assert.equal(isSheetDrag(2, 20), true);
  assert.equal(isSheetDrag(0, 3), false);
  assert.equal(isSheetDrag(30, 12), false);
  assert.equal(isSheetDrag(0, -40), false);
});
