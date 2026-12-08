import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { jsxRuntime, loadModule, transpile } from "./helpers/chart-mocks.mjs";

const geometry = loadModule("src/design/section-order.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("a section can cross several slots without losing its hidden state or contents", () => {
  const rows = [{ key: "a", shown: false, picks: [1, 2] }, { key: "b" }, { key: "c" }, { key: "d" }];
  const reordered = geometry.reorderSection(rows, 0, 3);
  assert.deepEqual(plain(reordered.map((row) => row.key)), ["b", "c", "d", "a"]);
  assert.strictEqual(reordered[3], rows[0]);
  assert.deepEqual(rows.map((row) => row.key), ["a", "b", "c", "d"]);
  assert.deepEqual(plain(geometry.reorderSection(reordered, 3, 0)), rows);
  assert.deepEqual(plain(geometry.reorderSection(rows, 0, -1)), rows);
  assert.deepEqual(plain(geometry.reorderSection(rows, 3, 4)), rows);
});

test("drag thresholds respect expanded cards and work in both directions", () => {
  const heights = [64, 300, 64, 64];
  assert.equal(geometry.sectionDropIndex(heights, 0, 154, 10), 0);
  assert.equal(geometry.sectionDropIndex(heights, 0, 155, 10), 1);
  assert.equal(geometry.sectionDropIndex(heights, 0, 347, 10), 2);
  assert.equal(geometry.sectionDropIndex(heights, 0, 10000, 10), 3);
  assert.equal(geometry.sectionDropIndex(heights, 3, -37, 10), 2);
  assert.equal(geometry.sectionDropIndex(heights, 3, -228, 10), 2);
  assert.equal(geometry.sectionDropIndex(heights, 3, -229, 10), 1);
  assert.equal(geometry.sectionDropIndex(heights, 3, -10000, 10), 0);
});

test("edge scrolling stops in the middle and speeds up toward either edge", () => {
  assert.equal(geometry.sectionScrollStep(350, 100, 500), 0);
  assert.equal(geometry.sectionScrollStep(100, 100, 500), -12);
  assert.equal(geometry.sectionScrollStep(600, 100, 500), 12);
  assert.ok(geometry.sectionScrollStep(560, 100, 500) > 0);
  assert.ok(geometry.sectionScrollStep(560, 100, 500) < 12);
  assert.equal(geometry.sectionScrollStep(100, 100, 0), 0);
});

// Render the real shared list and its handle with deterministic hooks/native layout and a manual frame clock.
function screen({ disabled = false } = {}) {
  let current;
  const react = {
    useState(initial) {
      const context = current, index = context.index++;
      if (!(index in context.slots)) context.slots[index] = typeof initial === "function" ? initial() : initial;
      return [context.slots[index], (value) => { context.slots[index] = typeof value === "function" ? value(context.slots[index]) : value; }];
    },
    useRef(initial) {
      const context = current, index = context.index++;
      return context.slots[index] ??= { current: initial };
    },
    useEffect(effect, deps) {
      const context = current, index = context.index++;
      const previous = context.slots[index];
      if (!deps || !previous || deps.some((value, i) => value !== previous.deps[i])) {
        context.effects.push(() => { previous?.cleanup?.(); context.slots[index] = { deps, cleanup: effect() }; });
      }
    },
    useMemo(fn, deps) {
      const context = current, index = context.index++;
      const previous = context.slots[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) context.slots[index] = { deps, value: fn() };
      return context.slots[index].value;
    },
  };
  const frames = new Map(), commits = [], announcements = [], scrolls = [], dragging = [];
  let timerId = 0;
  const exports = {};
  const modules = {
    react, "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable", ScrollView: "ScrollView", PanResponder: { create: (handlers) => ({ panHandlers: handlers }) }, AccessibilityInfo: { announceForAccessibility: (text) => announcements.push(text) } },
    "../design/ui": { Icon: "Icon", useUI: () => ({ c: {}, s: {} }) },
    "../design/section-order": geometry,
  };
  vm.runInNewContext(transpile("src/components/section-order-list.tsx"), {
    exports, require: (name) => modules[name],
    setInterval: (fn) => { frames.set(++timerId, fn); return timerId; }, clearInterval: (id) => frames.delete(id),
  });
  const harness = (component) => {
    const context = { index: 0, slots: [], effects: [] };
    return {
      render(props) { current = context; context.index = 0; context.effects = []; const tree = component(props); context.effects.forEach((fn) => fn()); return tree; },
      unmount() { context.slots.forEach((slot) => slot?.cleanup?.()); },
    };
  };
  const rows = ["Schedule", "Friends", "Recaps", "Activity"].map((label, index) => ({ key: String(index), label, shown: index !== 2, detail: index === 1 ? "4/4 picked" : undefined }));
  const list = harness(exports.SectionOrderList);
  const props = { rows, disabled, onReorder: (value) => commits.push(value), onToggle: () => {}, onDraggingChange: (value) => dragging.push(value) };
  let tree;
  function render() { tree = list.render(props); return tree; }
  function all(node, match) {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap((child) => all(child, match));
    return [...(match(node) ? [node] : []), ...all(node.props?.children, match)];
  }
  function scroller() { return all(tree, (node) => node.type === "ScrollView")[0]; }
  render();
  tree.props.ref.current = { measureInWindow: (fn) => fn(0, 100, 400, 300) };
  scroller().props.ref.current = { scrollTo: (value) => scrolls.push(value) };
  tree.props.onLayout();
  scroller().props.onContentSizeChange(400, 900);
  all(tree, (node) => node.key != null && node.props?.onLayout).forEach((node) => node.props.onLayout({ nativeEvent: { layout: { height: 64 } } }));
  const handleNode = all(tree, (node) => typeof node.type === "function")[0];
  const handle = harness(handleNode.type);
  const handleTree = handle.render(handleNode.props);
  return { list, render, scroller, handle: handleTree.props, frames, commits, announcements, scrolls, dragging, rows, all, get tree() { return tree; } };
}

test("drag previews disable scrolling; a drop commits once and cancellation commits nothing", () => {
  const page = screen();
  page.handle.onPanResponderGrant(null, { y0: 180 });
  page.handle.onPanResponderMove(null, { moveY: 350 });
  page.render();
  assert.equal(page.scroller().props.scrollEnabled, false);
  assert.equal(page.commits.length, 0, "previews do not persist partial orders");
  page.handle.onPanResponderRelease();
  page.render();
  assert.equal(page.scroller().props.scrollEnabled, true);
  assert.deepEqual(plain(page.commits[0].map((row) => row.key)), ["1", "2", "0", "3"]);
  assert.equal(page.commits[0][1].shown, false);
  assert.match(page.announcements[0], /position 3 of 4/);
  assert.equal(page.frames.size, 0);
  page.handle.onPanResponderGrant(null, { y0: 180 });
  page.handle.onPanResponderMove(null, { moveY: 400 });
  page.handle.onPanResponderTerminate();
  assert.equal(page.commits.length, 1);
  assert.equal(page.frames.size, 0);
  assert.deepEqual(page.dragging, [true, false, true, false]);
});

test("holding a drag at the bottom scrolls and carries the card to its new slot", () => {
  const page = screen();
  page.handle.onPanResponderGrant(null, { y0: 390 });
  for (let frame = 0; frame < 60; frame++) [...page.frames.values()].forEach((fn) => fn());
  assert.equal(page.scrolls.at(-1).y, 600, "scrolling clamps at the end of the content");
  page.handle.onPanResponderRelease();
  assert.deepEqual(plain(page.commits[0].map((row) => row.key)), ["1", "2", "3", "0"]);
  assert.equal(page.frames.size, 0);
});

test("accessible moves respect the first boundary and preserve complete rows", () => {
  const page = screen();
  page.handle.onAccessibilityAction({ nativeEvent: { actionName: "decrement" } });
  assert.equal(page.commits.length, 0);
  page.handle.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
  assert.strictEqual(page.commits[0][0], page.rows[1]);
  assert.strictEqual(page.commits[0][1], page.rows[0]);
  const disabled = screen({ disabled: true });
  assert.equal(disabled.handle.onStartShouldSetPanResponder(), false);
  disabled.handle.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
  assert.equal(disabled.commits.length, 0);
});

test("unmounting during an edge drag clears the frame timer without saving", () => {
  const page = screen();
  page.handle.onPanResponderGrant(null, { y0: 390 });
  assert.equal(page.frames.size, 1);
  page.list.unmount();
  assert.equal(page.frames.size, 0);
  assert.equal(page.commits.length, 0);
});

test("a dragged home order and visibility survive a fresh preferences load", async () => {
  let saved;
  const preferences = loadModule("src/data/home-preferences.ts", { "@react-native-async-storage/async-storage": { getItem: async () => saved, setItem: async (_key, value) => { saved = value; } } });
  const initial = preferences.defaultHomePreferences;
  const next = { order: geometry.reorderSection(initial.order, 6, 0), enabled: { ...initial.enabled, friends: false } };
  await preferences.saveHomePreferences(next);
  assert.deepEqual(plain(await preferences.loadHomePreferences()), plain(next));
});
