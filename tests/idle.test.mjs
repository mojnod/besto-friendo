import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function scheduler(withIdle = true) {
  const timers = new Map(), idle = new Map(), delays = [];
  let id = 0;
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/design/idle.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports,
    setTimeout: (callback, delay) => { delays.push(delay); timers.set(++id, callback); return id; }, clearTimeout: (key) => timers.delete(key),
    ...(withIdle ? { requestIdleCallback: (callback) => { idle.set(++id, callback); return id; }, cancelIdleCallback: (key) => idle.delete(key) } : {}),
  });
  const drain = (queue) => { const callbacks = [...queue.values()]; queue.clear(); callbacks.forEach((callback) => callback()); };
  return { ...exports, delays, turn: () => { drain(timers); drain(idle); }, pending: () => timers.size + idle.size, timers: () => drain(timers) };
}

test("screen warmups run one per idle turn, with a yield between mounts", () => {
  const s = scheduler(), calls = [];
  s.runIdleTasks([1, 2, 3].map((n) => () => calls.push(n)), 2000);
  for (const expected of [[1], [1, 2], [1, 2, 3]]) { s.turn(); assert.deepEqual(calls, expected); }
  assert.equal(s.pending(), 0);
});

test("leaving cancels remaining warmups, including a queued idle callback", () => {
  const s = scheduler(), calls = [];
  const stop = s.runIdleTasks([() => calls.push(1), () => calls.push(2)]);
  s.turn(); s.timers(); stop(); s.turn();
  assert.deepEqual(calls, [1]);
  assert.equal(s.pending(), 0);
});

test("warmups still yield when requestIdleCallback is unavailable", () => {
  const s = scheduler(false), calls = [];
  s.runIdleTasks([() => calls.push(1), () => calls.push(2)]);
  s.turn(); assert.deepEqual(calls, [1]);
  s.turn(); assert.deepEqual(calls, [1, 2]);
});

test("screen preloads leave time for each mount to commit before scheduling the next", () => {
  const s = scheduler();
  s.runIdleTasks([() => {}, () => {}, () => {}], 300, 250);
  s.turn(); s.turn(); s.turn();
  assert.deepEqual(s.delays, [300, 250, 250]);
});

test("only tab screens are prefetched, so a preloaded stack screen never shows through a new one", () => {
  const layout = fs.readFileSync("src/app/(tabs)/_layout.tsx", "utf8");
  const list = /const PREFETCHED_TABS = \[([^\]]*)\]/.exec(layout);
  assert.ok(list, "the prefetched routes are listed in one place");
  const hrefs = [...list[1].matchAll(/"\/([^"]+)"/g)].map((match) => match[1]);
  assert.ok(hrefs.length > 0);
  for (const href of hrefs) assert.ok(fs.existsSync(`src/app/(tabs)/${href}.tsx`), `/${href} is a tab route`);
  assert.equal((layout.match(/router\.prefetch\(/g) ?? []).length, 1, "nothing else prefetches routes");
});

// A clock and an interval the test drives: each tick() advances time by `step` ms and fires the interval.
function settledClock() {
  let now = 0, interval = null;
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/design/idle.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, Date: { now: () => now },
    setInterval: (callback) => { interval = callback; return 1; }, clearInterval: () => { interval = null; },
    setTimeout: () => 0, clearTimeout: () => {},
  });
  return { ...exports, tick: (step = 100) => { now += step; interval?.(); }, running: () => interval != null };
}

test("a settled task waits until the JS thread has run on time for the quiet period", () => {
  const clock = settledClock();
  let ran = 0;
  clock.runWhenSettled(() => { ran++; }, 1000, 15000);
  for (let i = 0; i < 6; i++) clock.tick(100);
  clock.tick(700); // a stall: the 100 ms timer fired 600 ms late, so the quiet period starts again
  for (let i = 0; i < 9; i++) clock.tick(100);
  assert.equal(ran, 0, "900 ms of quiet after the stall is not yet enough");
  clock.tick(100);
  assert.equal(ran, 1);
  assert.equal(clock.running(), false);
});

test("a settled task still runs by its deadline when the thread never quiets", () => {
  const clock = settledClock();
  let ran = 0;
  clock.runWhenSettled(() => { ran++; }, 1000, 3000);
  for (let i = 0; i < 6; i++) clock.tick(500); // every tick late
  assert.equal(ran, 1);
});

test("tab prefetches wait for the app to settle, one at a time", () => {
  const layout = fs.readFileSync("src/app/(tabs)/_layout.tsx", "utf8");
  assert.match(layout, /runSettledTasks\(PREFETCHED_TABS\.map/);
});

test("a settled task also waits for a pause in touches", () => {
  const clock = settledClock();
  let ran = 0;
  clock.runWhenSettled(() => { ran++; }, 500, 15000);
  for (let i = 0; i < 6; i++) clock.tick(100);
  assert.equal(ran, 1, "quiet and untouched: it runs");
  clock.noteTouch();
  clock.runWhenSettled(() => { ran++; }, 500, 15000);
  for (let i = 0; i < 15; i++) clock.tick(100);
  assert.equal(ran, 1, "1.5 s after a touch is too soon");
  for (let i = 0; i < 6; i++) clock.tick(100);
  assert.equal(ran, 2);
});
