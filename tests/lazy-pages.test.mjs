import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/chart-mocks.mjs";

// A tiny hook runtime: hooks keep their slots across renders, and useMemo recomputes only when a dependency changes.
function harness() {
  const slots = [];
  let cursor = 0, updatedDuringRender = false;
  const changed = (held, deps) => !held || deps.some((value, i) => !Object.is(value, held.deps[i]));
  const react = {
    useState(initial) {
      const at = cursor++;
      if (!(at in slots)) slots[at] = { value: typeof initial === "function" ? initial() : initial };
      return [slots[at].value, (next) => { updatedDuringRender = true; slots[at].value = typeof next === "function" ? next(slots[at].value) : next; }];
    },
    useMemo(factory, deps) { const at = cursor++; if (changed(slots[at], deps)) slots[at] = { deps, value: factory() }; return slots[at].value; },
    useEffect() { cursor++; },
  };
  const { useMountedPages: renderHook } = loadModule("src/design/lazy-pages.ts", { react, "./idle": { runWhenIdle: () => () => undefined } });
  // Like React, a render that set state is thrown away and run again before anything sees its result.
  return (index, count) => {
    let result;
    do { updatedDuringRender = false; cursor = 0; result = renderHook(index, count); } while (updatedDuringRender);
    return result;
  };
}

test("the mounted-pages array keeps its identity until a page mounts", () => {
  const render = harness();
  const first = render(1, 4);
  assert.deepEqual(first, [false, true, false, false]);
  // Effects keyed on this array must not re-run on an ordinary re-render: a fresh array every render made
  // Discover reload the season on every render until React stopped with "Maximum update depth exceeded".
  assert.equal(render(1, 4), first);
  const moved = render(2, 4);
  assert.notEqual(moved, first);
  assert.deepEqual(moved, [false, true, true, false]);
  assert.equal(render(2, 4), moved);
});
