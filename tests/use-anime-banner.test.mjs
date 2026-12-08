import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function harness(cached = new Map()) {
  let state = null;
  let dependencies;
  let cleanup;
  let effect;
  const requests = [];
  const source = ts.transpileModule(fs.readFileSync("src/data/use-anime-banner.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Number, require(name) {
    if (name === "react") return {
      useState: () => [state, (next) => { state = next; }],
      useEffect(next, deps) {
        if (!dependencies || deps.some((value, index) => value !== dependencies[index])) {
          cleanup?.(); dependencies = deps; effect = next;
        }
      },
    };
    return {
      peekAnimeBanner: (id) => cached.get(id),
      fetchAnimeBanner(id) {
        return new Promise((resolve, reject) => { requests.push({ id, resolve, reject }); });
      },
    };
  } });
  return {
    requests,
    render(id, preview) {
      const result = exports.useAnimeBanner(id, preview);
      if (effect) { const next = effect; effect = null; cleanup = next(); }
      return result;
    },
    unmount: () => cleanup?.(),
  };
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

test("first visit remains pending until the custom banner lookup completes", async () => {
  const view = harness();
  assert.equal(view.render(1).loading, true);
  assert.equal(view.render(1).image, null);
  view.requests[0].resolve("https://storage.example/custom.jpg");
  await settle();
  assert.equal(view.render(1).image, "https://storage.example/custom.jpg");
  assert.equal(view.render(1).loading, false);
});

test("poster fallback becomes eligible only after confirmed absence", async () => {
  const view = harness();
  assert.equal(view.render(1).loading, true);
  view.requests[0].resolve(null);
  await settle();
  assert.equal(view.render(1).loading, false);
  assert.equal(view.render(1).image, null);
});

test("cached banner and cached absence paint without a pending frame", () => {
  const view = harness(new Map([[1, "https://storage.example/custom.jpg"], [2, null]]));
  assert.equal(view.render(1).image, "https://storage.example/custom.jpg");
  assert.equal(view.render(1).loading, false);
  assert.equal(view.render(2).loading, false);
  assert.equal(view.render(2).image, null);
});

test("changing title hides the previous banner and ignores its late response", async () => {
  const view = harness();
  view.render(1);
  assert.equal(view.render(2).loading, true);
  view.requests[0].resolve("https://storage.example/old.jpg");
  await settle();
  assert.equal(view.render(2).image, null);
  assert.equal(view.render(2).loading, true);
  view.requests[1].resolve("https://storage.example/new.jpg");
  await settle();
  assert.equal(view.render(2).image, "https://storage.example/new.jpg");
});

test("resolved state for an earlier route cannot leak into another title", async () => {
  const view = harness();
  view.render(1);
  view.requests[0].resolve("https://storage.example/old.jpg");
  await settle();
  assert.equal(view.render(1).loading, false);
  assert.equal(view.render(2).image, null);
  assert.equal(view.render(2).loading, true);
});

test("a failed request unlocks fallback without an unhandled rejection", async () => {
  const view = harness();
  view.render(1);
  view.requests[0].reject(new Error("network failure"));
  await settle();
  assert.equal(view.render(1).loading, false);
  assert.equal(view.render(1).image, null);
});

test("a preview banner skips fetching, and an invalid ID never remains pending", () => {
  const view = harness();
  assert.equal(view.render(1, "https://storage.example/preview.jpg").loading, false);
  assert.equal(view.requests.length, 0);
  assert.equal(view.render(NaN).loading, false);
  assert.equal(view.requests.length, 0);
});
