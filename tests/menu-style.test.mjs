import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load() {
  const source = ts.transpileModule(fs.readFileSync("src/design/menu-style.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports });
  return exports;
}
const { opensAsPopover, POPOVER_MAX_OPTIONS } = load();

test("a short list opens as a menu under its button", () => {
  assert.equal(opensAsPopover(2), true);
  assert.equal(opensAsPopover(POPOVER_MAX_OPTIONS), true);
});

test("a long list, like genres, themes or seasons, opens as a bottom sheet", () => {
  assert.equal(opensAsPopover(POPOVER_MAX_OPTIONS + 1), false);
  assert.equal(opensAsPopover(40), false);
});

test("an empty list has no menu to open", () => {
  assert.equal(opensAsPopover(0), false);
});
