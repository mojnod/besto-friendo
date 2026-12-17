import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { transformFileSync } from "@babel/core";

test("compiled zoom worklets resolve defaults on an isolated UI runtime", () => {
  const { code } = transformFileSync("src/components/image-viewer-model.ts", {
    presets: ["babel-preset-expo"], caller: { name: "metro", platform: "android" },
  });
  const exports = {};
  vm.runInNewContext(code, { exports, global: globalThis });
  // The UI runtime receives the compiled function and its closure, without module globals.
  const compile = fn => {
    const closure = Object.fromEntries(Object.entries(fn.__closure).map(([key, value]) =>
      [key, value?.__initData ? compile(value) : value]));
    return vm.runInNewContext("(" + fn.__initData.code + ")").bind({ __closure: closure });
  };
  assert.equal(compile(exports.rubberZoom)(6), 5.25);
  assert.equal(compile(exports.clampZoom)(6), 5);
  const size = { width: 100, height: 200 };
  assert.equal(compile(exports.doubleTapTarget)(1, 50, 50, size, size).scale, 2.5);
});
