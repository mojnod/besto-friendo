import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(screen = { width: 411, height: 914 }) {
  const listeners = [];
  const calls = [];
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync("src/design/orientation.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const Dimensions = { get: () => screen, addEventListener: (_event, listener) => { listeners.push(listener); return { remove: () => listeners.splice(listeners.indexOf(listener), 1) }; } };
  vm.runInNewContext(source, { exports, Math, Promise, require: (name) => name === "react-native" ? { Dimensions } : {} });
  const api = { OrientationLock: { PORTRAIT_UP: 3 }, lockAsync: async (lock) => { calls.push(["lock", lock]); }, unlockAsync: async () => { calls.push(["unlock"]); } };
  return { ...exports, api, calls, resize: (width, height) => listeners.forEach((listener) => listener({ screen: { width, height } })), listeners };
}

test("a phone is locked upright, a tablet is left free, whichever way up it starts", () => {
  const { isPhoneScreen } = load();
  assert.equal(isPhoneScreen(411, 914), true);
  assert.equal(isPhoneScreen(914, 411), true, "a phone held sideways is still a phone");
  assert.equal(isPhoneScreen(800, 1280), false);
  assert.equal(isPhoneScreen(1280, 800), false);
});

test("a foldable locks when folded and unlocks when opened, once per change", async () => {
  const m = load({ width: 411, height: 914 });
  const stop = m.keepPhonesUpright(m.api);
  m.resize(412, 915); // still a phone: nothing new
  m.resize(884, 1104); // unfolded
  m.resize(411, 914); // folded again
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(m.calls)), [["lock", 3], ["unlock"], ["lock", 3]]);
  stop();
  assert.equal(m.listeners.length, 0);
});

test("a failed lock never throws", async () => {
  const m = load();
  await m.applyOrientation(400, 800, { ...m.api, lockAsync: async () => { throw new Error("not supported"); } });
});
