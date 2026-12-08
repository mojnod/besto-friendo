import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { transpile } from "./helpers/chart-mocks.mjs";

function load(now = () => 1_000_000) {
  const calls = [];
  // A chainable stand-in for Gesture.Native(): every method records itself and returns the same object.
  const native = {
    blocksExternalGesture(gesture) { calls.push(["blocksExternalGesture", gesture]); return native; },
    shouldCancelWhenOutside(value) { calls.push(["shouldCancelWhenOutside", value]); return native; },
  };
  const modules = {
    "react-native-gesture-handler": { Gesture: { Native: () => native } },
    "react-native-reanimated": { makeMutable: (value) => ({ value }) },
  };
  const exports = {};
  vm.runInNewContext(transpile("src/design/drag-lock.ts"), { exports, require: (name) => modules[name], Date: { now } });
  return { ...exports, calls, native };
}

test("a sideways scroller blocks the page swipe and keeps the touch when the finger leaves it", () => {
  const { sidewaysScrollerGesture, calls, native } = load();
  const pageSwipe = { id: "page swipe" };
  assert.equal(sidewaysScrollerGesture(pageSwipe), native, "the configured gesture is what is returned");
  assert.deepEqual(calls, [["blocksExternalGesture", pageSwipe], ["shouldCancelWhenOutside", false]],
    "a native-view handler would otherwise cancel its scroll view the moment the finger left its bounds");
});

test("a touch on a scroller blocks the page swipe until it lifts, is cancelled or the drag ends", () => {
  const { dragLockHandlers, pagerBlocked } = load();
  assert.equal(pagerBlocked(), false);
  dragLockHandlers.onTouchStart();
  assert.equal(pagerBlocked(), true);
  dragLockHandlers.onTouchEnd();
  assert.equal(pagerBlocked(), false);
  dragLockHandlers.onTouchStart();
  dragLockHandlers.onTouchCancel();
  assert.equal(pagerBlocked(), false);
  dragLockHandlers.onTouchStart();
  dragLockHandlers.onScrollEndDrag();
  assert.equal(pagerBlocked(), false);
});

test("the lock lapses on its own if a lift is never reported", () => {
  let clock = 1_000_000;
  const { dragLockHandlers, pagerBlocked } = load(() => clock);
  dragLockHandlers.onTouchStart();
  clock += 5_900;
  assert.equal(pagerBlocked(), true);
  clock += 200;
  assert.equal(pagerBlocked(), false);
});
