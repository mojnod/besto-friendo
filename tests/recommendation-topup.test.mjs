import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function setup() {
  const cells = [], calls = [];
  let index = 0, effects = [];
  const react = {
    useRef(initial) { const at = index++; return cells[at] ??= { current: initial }; },
    useEffect(callback, deps) {
      const at = index++;
      if (!cells[at] || deps.some((value, i) => value !== cells[at][i])) {
        cells[at] = deps; effects.push(callback);
      }
    },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/data/use-recommendation-queue.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: (name) => name === "react" ? react : {} });
  const refresh = async (options) => { calls.push(options); };
  const render = (props = {}) => {
    index = 0; effects = [];
    exports.useRecommendationTopUp({ enabled: true, count: 6, loading: false, error: "", filterKey: "Shows", refresh, ...props });
    effects.forEach((callback) => callback());
  };
  return { calls, render };
}

test("a six-title cached grid forces one refill, even while the cache is otherwise fresh", () => {
  const m = setup();
  m.render({ loading: true });
  assert.equal(m.calls.length, 0);
  m.render();
  assert.equal(m.calls.length, 1);
  assert.equal(m.calls[0].force, true);
  assert.equal(m.calls[0].reconcile, true);
  m.render({ loading: true }); m.render(); m.render({ count: 5 });
  assert.equal(m.calls.length, 1, "a genuinely short response must not cause a request loop");
  m.render({ count: 8 });
  assert.equal(m.calls.length, 1);
});

test("filters get their own refill, while complete rows and hidden Search panes do not fetch", () => {
  const m = setup();
  m.render({ count: 8 });
  m.render({ enabled: false });
  m.render({ error: "offline" });
  assert.equal(m.calls.length, 0);
  m.render();
  m.render({ filterKey: "Movies" });
  m.render({ filterKey: "Movies", count: 4 });
  m.render({ filterKey: "Shows:Fantasy" });
  assert.equal(m.calls.length, 3);
});

test("an empty list still gets one bounded refill for its filters", () => {
  const m = setup();
  m.render({ count: 0 }); m.render({ count: 0 });
  assert.equal(m.calls.length, 1);
  m.render({ count: 0, filterKey: "Movies" });
  assert.equal(m.calls.length, 2);
});
