import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

function world(onDismiss = () => {}) {
  const queued = [], exports = {}, release = {}, shared = [];
  let index = 0;
  vm.runInNewContext(compile("src/design/sheet-release.ts"), { exports: release });
  const modules = {
    react: { useRef: (value) => ({ current: value }), useLayoutEffect: (effect) => effect(), useCallback: (fn) => fn, useMemo: (fn) => fn() },
    "./motion": { useReducedMotion: () => false }, "./sheet-release": release,
    "react-native-reanimated": { useSharedValue: (value) => shared[index++] ?? (shared[index - 1] = { value }), cancelAnimation: () => {}, withSpring: (value) => value },
    "react-native-worklets": { scheduleOnRN: (fn, ...args) => queued.push(() => fn(...args)) },
    "react-native-gesture-handler": { Gesture: { Pan: () => { const callbacks = {}; const builder = new Proxy(callbacks, { get: (_, key) => key === "__handlers" ? callbacks : (value) => { callbacks[key] = value; return builder; } }); return builder; } } },
  };
  vm.runInNewContext(compile("src/design/sheet-drag.ts"), { exports, require: (name) => modules[name] });
  const offset = { value: 0 };
  const gesture = exports.useSheetTopDrag({ offset, onDismiss }).__handlers;
  let activated = 0, failed = 0;
  const manager = { activate: () => { activated++; gesture.onStart(); }, fail: () => { failed++; } };
  const touch = (x, y, localY = 20) => ({ numberOfTouches: 1, changedTouches: [{ absoluteX: x, absoluteY: y, y: localY }] });
  return { gesture, offset, manager, touch, queued, active: () => activated, failed: () => failed, drain: () => { queued.splice(0).forEach((fn) => fn()); } };
}

test("sheet movement and a short-drag restore need no JS-thread callbacks", () => {
  const s = world();
  s.gesture.onTouchesDown(s.touch(100, 500), s.manager);
  s.gesture.onTouchesMove(s.touch(102, 530), s.manager);
  assert.equal(s.active(), 1);
  s.gesture.onUpdate({ translationY: 40 });
  assert.equal(s.offset.value, 40);
  assert.equal(s.queued.length, 0);
  s.gesture.onEnd({ translationY: 40, velocityY: 100 }); s.gesture.onFinalize();
  assert.equal(s.offset.value, 0);
  assert.equal(s.queued.length, 0);
});

test("a flick uses px-per-second velocity, crosses to JS once, and a refused close restores", () => {
  let calls = 0;
  const s = world(() => { calls++; return false; });
  s.gesture.onTouchesDown(s.touch(100, 500), s.manager);
  s.gesture.onTouchesMove(s.touch(100, 530), s.manager);
  s.gesture.onUpdate({ translationY: 50 });
  s.gesture.onEnd({ translationY: 50, velocityY: 1400 }); s.gesture.onFinalize();
  assert.equal(s.offset.value, 50);
  assert.equal(calls, 0);
  assert.equal(s.queued.length, 1);
  s.drain(); assert.equal(calls, 1); assert.equal(s.offset.value, 0);
});

test("below-handle touches, sideways movement and taps cannot reset an opening sheet", () => {
  const s = world(); s.offset.value = 400;
  s.gesture.onTouchesDown(s.touch(100, 500, 200), s.manager);
  s.gesture.onFinalize();
  assert.equal(s.failed(), 1); assert.equal(s.offset.value, 400);
  s.gesture.onTouchesDown(s.touch(100, 500), s.manager);
  s.gesture.onTouchesMove(s.touch(150, 510), s.manager);
  assert.equal(s.failed(), 2); assert.equal(s.active(), 0);
});

test("cancellation after activation restores the sheet without asking to dismiss", () => {
  const s = world();
  s.gesture.onTouchesDown(s.touch(100, 500), s.manager);
  s.gesture.onTouchesMove(s.touch(100, 530), s.manager);
  s.gesture.onUpdate({ translationY: 80 }); s.gesture.onFinalize();
  assert.equal(s.offset.value, 0); assert.equal(s.queued.length, 0);
});
