import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

test("a queued native event uses the latest committed callback without changing identity", () => {
  const hooks = [], layouts = [];
  let cursor = 0;
  const react = {
    useRef(value) { const i = cursor++; return hooks[i] ?? (hooks[i] = { current: value }); },
    useLayoutEffect(effect) { layouts.push(effect); },
    useCallback(callback) { const i = cursor++; return hooks[i] ?? (hooks[i] = callback); },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/design/use-event-callback.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, require: () => react });
  const render = (value) => { cursor = 0; return exports.useEventCallback((argument) => `${value}:${argument}`); };
  const first = render("old"); layouts.shift()();
  const next = render("new");
  assert.strictEqual(first, next);
  assert.equal(first("drag"), "old:drag", "uncommitted renders must not affect native events");
  layouts.shift()();
  assert.equal(first("drag"), "new:drag");
});
