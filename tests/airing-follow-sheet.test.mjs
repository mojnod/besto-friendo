import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (path) => ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const jsx = (type, props) => ({ type, props });
const textOf = (node) => node == null ? "" : Array.isArray(node) ? node.map(textOf).join(" ") : typeof node === "object" ? textOf(node.props?.children) : String(node);

test("Follow Shows counts down while open and stops its clock when closed", async () => {
  let now = Date.parse("2026-10-16T13:00:00Z"), index = 0, fetches = 0;
  class Clock extends Date { static now() { return now; } }
  const cells = [], effects = [], timers = new Map();
  const slot = (create) => { const at = index++; return cells[at] ?? (cells[at] = create()); };
  const react = {
    useState: (initial) => { const cell = slot(() => ({ value: typeof initial === "function" ? initial() : initial })); return [cell.value, (next) => { cell.value = typeof next === "function" ? next(cell.value) : next; }]; },
    useEffect: (effect, deps) => {
      const cell = slot(() => ({}));
      if (!cell.deps || deps.some((dep, at) => dep !== cell.deps[at])) {
        cell.deps = deps;
        effects.push(() => { cell.cleanup?.(); cell.cleanup = effect(); });
      }
    },
  };
  const feed = {};
  vm.runInNewContext(compile("src/data/home-feed.ts"), { exports: feed, require: () => ({}), Date: Clock });
  const modules = {
    react, "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", View: "View", useWindowDimensions: () => ({ height: 800 }) },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }) },
    "../data/airing-schedule": { localDayTime: () => "Today 10:00 PM" },
    "../data/home-feed": { ...feed, fetchAiringOptions: async () => {
      fetches++;
      return { shows: [{ id: 1, title: "Show", nextEpisode: 3, nextAt: "2026-10-16T14:00:00Z" }], upcoming: [], followed: new Map() };
    } },
  };
  const component = {};
  vm.runInNewContext(compile("src/components/airing-follow-sheet.tsx"), {
    exports: component, require: (name) => modules[name] ?? {}, Date: Clock,
    setInterval: (callback, delay) => { assert.equal(delay, 60000); const key = {}; timers.set(key, callback); return key; },
    clearInterval: (key) => timers.delete(key),
  });
  const render = (visible) => {
    index = 0;
    const tree = component.AiringFollowSheet({ visible, onClose() {}, onChanged() {} });
    effects.splice(0).forEach((effect) => effect());
    return tree;
  };
  render(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(textOf(render(true)), /1h 0m/);
  now += 15 * 60000;
  for (const timer of timers.values()) timer();
  assert.match(textOf(render(true)), /45m/);
  assert.equal(fetches, 1, "clock ticks do not fetch the schedule again");
  render(false);
  assert.equal(timers.size, 0, "hidden sheets do not keep a clock running");
  now += 10 * 60000;
  render(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(textOf(render(true)), /35m/);
  assert.equal(timers.size, 1);
});
