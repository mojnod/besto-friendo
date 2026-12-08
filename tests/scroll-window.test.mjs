import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/design/scroll-window.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const sandbox = { exports: {}, Math, Set };
vm.runInNewContext(source, sandbox);
const { firstVisibleRow, visibleRowCount, rowRange, initialRange, createOffsetStore, WINDOW_OVERSCAN, WINDOW_STEP } = sandbox.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

const H = 68;

test("the first visible row follows the scroll position past where the list starts", () => {
  assert.equal(firstVisibleRow({ offset: 1000, listTop: 1000, rowHeight: H }), 0);
  assert.equal(firstVisibleRow({ offset: 1000 + 10 * H, listTop: 1000, rowHeight: H }), 10);
  assert.equal(firstVisibleRow({ offset: 1000 + 10 * H + 30, listTop: 1000, rowHeight: H }), 10, "partly scrolled past a row still has it at the top");
});

test("while the list is below the screen the first row is negative, and builds only the top", () => {
  assert.ok(firstVisibleRow({ offset: 0, listTop: 900, rowHeight: H }) < 0);
  const range = rowRange({ first: firstVisibleRow({ offset: 0, listTop: 900, rowHeight: H }), visibleRows: 12, total: 500 });
  assert.equal(range.start, 0);
  assert.ok(range.end < 40);
});

test("the window covers the screen and a margin either side", () => {
  const { start, end } = rowRange({ first: 100, visibleRows: 12, total: 1000 });
  assert.ok(start <= 100 - WINDOW_OVERSCAN + 0, `start ${start}`);
  assert.ok(end >= 100 + 12 + WINDOW_OVERSCAN, `end ${end}`);
});

test("the window is the same for every position within a step, so the list re-renders every few rows", () => {
  const key = (first) => JSON.stringify(rowRange({ first, visibleRows: 12, total: 1000 }));
  for (let first = 100; first < 100 + WINDOW_STEP; first++) assert.equal(key(first), key(100));
  assert.notEqual(key(100 + WINDOW_STEP), key(100));
});

test("a row on screen is always inside the window, wherever the step fell", () => {
  for (let first = 0; first < 200; first++) {
    const { start, end } = rowRange({ first, visibleRows: 12, total: 1000 });
    assert.ok(start <= Math.max(0, first), `first ${first}`);
    assert.ok(end >= Math.min(1000, first + 12), `first ${first}`);
  }
});

test("the window never leaves the list", () => {
  assert.deepEqual(plain(rowRange({ first: 990, visibleRows: 12, total: 1000 })).end, 1000);
  assert.deepEqual(plain(rowRange({ first: 5000, visibleRows: 12, total: 100 })), { start: 100, end: 100 });
  assert.deepEqual(plain(rowRange({ first: 0, visibleRows: 12, total: 0 })), { start: 0, end: 0 });
});

test("how many rows fit a screen counts one partly in view", () => {
  assert.equal(visibleRowCount(800, H), Math.ceil(800 / H) + 1);
  assert.equal(visibleRowCount(0, H), 0);
});

test("before it has measured, the list builds enough to fill a screen and no more", () => {
  const range = plain(initialRange(1000, 800, H));
  assert.equal(range.start, 0);
  assert.ok(range.end >= visibleRowCount(800, H) && range.end < 40);
  assert.deepEqual(plain(initialRange(5, 800, H)), { start: 0, end: 5 });
});

/** A frame the test ends by hand. */
function manualFrames() {
  const queued = [];
  return { schedule: (run) => { queued.push(run); }, flush: () => { for (const run of queued.splice(0)) run(); }, get count() { return queued.length; } };
}

test("the offset store tells its listeners only when the offset changes", () => {
  const frames = manualFrames();
  const store = createOffsetStore(frames.schedule);
  let calls = 0;
  const stop = store.subscribe(() => { calls += 1; });
  store.set(100);
  frames.flush();
  store.set(100);
  frames.flush();
  store.set(200);
  frames.flush();
  assert.equal(calls, 2);
  assert.equal(store.get(), 200);
  stop();
  store.set(300);
  frames.flush();
  assert.equal(calls, 2);
});

test("listeners hear about a write on the next frame, never inside the writer's own call", () => {
  const frames = manualFrames();
  const store = createOffsetStore(frames.schedule);
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  store.set(100);
  assert.equal(store.get(), 100, "the value is current at once");
  assert.equal(calls, 0, "no listener runs inside set");
  frames.flush();
  assert.equal(calls, 1);
});

test("many writes in one frame are one notification", () => {
  const frames = manualFrames();
  const store = createOffsetStore(frames.schedule);
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  for (let offset = 1; offset <= 30; offset++) store.set(offset);
  assert.equal(frames.count, 1);
  frames.flush();
  assert.equal(calls, 1);
  assert.equal(store.get(), 30);
});

test("a listener that writes again is told on a later frame, not in a loop", () => {
  const frames = manualFrames();
  const store = createOffsetStore(frames.schedule);
  let calls = 0;
  store.subscribe(() => { calls += 1; store.set(store.get() + 1); });
  store.set(1);
  frames.flush();
  assert.equal(calls, 1);
  assert.equal(frames.count, 1, "the listener's own write waits for the next frame");
});
