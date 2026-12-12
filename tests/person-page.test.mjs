import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/chart-mocks.mjs";

// One mounted route with a first-page effect and a freshly constructed Staff cursor on each render.
function mount(cached, fetchPage) {
  const slots = [];
  let cursor, previous, cleanup;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
    },
    useEffect(effect, deps) {
      if (previous && deps.every((value, i) => Object.is(value, previous[i]))) return;
      cleanup?.();
      previous = deps;
      cleanup = effect();
    },
  };
  const { usePersonPage: renderHook } = loadModule("src/components/person-screen.tsx", {
    react, "../data/error-message": { messageOf: (_, fallback) => fallback },
  });
  return () => {
    cursor = 0;
    return renderHook(7, () => cached, fetchPage, { roles: 2, credits: 2 }, "Missing", "Offline");
  };
}

test("a cached page stays visible on failure and rendering again does not repeat the request", async () => {
  const cached = { id: 7 };
  let requests = 0;
  const render = mount(cached, async () => { requests++; throw new Error(); });
  assert.equal(render().page, cached);
  await Promise.resolve();
  assert.equal(render().error, null);
  assert.equal(render().loading, false);
  assert.equal(requests, 1);
});

test("retry clears a missing page and a fresh first page resets both staff grids", async () => {
  let requests = 0;
  const render = mount(null, async (id) => ++requests === 1 ? null : { id });
  assert.equal(render().loading, true);
  await Promise.resolve();
  const missing = render();
  assert.equal(missing.error, "Missing");
  missing.setNext({ roles: 4, credits: 3 });
  missing.onRetry();
  assert.equal(render().loading, true);
  await Promise.resolve();
  assert.deepEqual(render().page, { id: 7 });
  assert.deepEqual(render().next, { roles: 2, credits: 2 });
  assert.equal(requests, 2);
});
