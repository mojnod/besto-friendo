import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime } from "./helpers/chart-mocks.mjs";

function selector({ currentSequence = 3, manga = false, disabled = false } = {}) {
  const state = [];
  let cursor = 0, selectedId = null, tree;
  const changes = [];
  const { WatchSessionSelector } = loadModule("src/components/watch-session-selector.tsx", {
    react: { useState: (initial) => { const at = cursor++; state[at] ??= initial; return [state[at], (next) => { state[at] = next; }]; } },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { Pressable: "button", ScrollView: "scroll", Text: "text", View: "view" },
    "../data/quick-log": { quickLogWatchLabel: (sequence) => sequence === 1 ? "Original watch" : `Rewatch ${sequence - 1}` },
    "../design/ui": { Icon: "icon", useUI: () => ({ c: {}, s: {} }) }, "./sheet-modal": { SheetModal: "sheet" },
  });
  const render = () => { cursor = 0; tree = WatchSessionSelector({ sessions: Array.from({ length: currentSequence }, (_, index) => ({ id: `s${index + 1}`, sequence: index + 1 })),
    currentSequence, manga, disabled, selectedId, onSelect: (id) => { selectedId = id; changes.push(id); } }); };
  function nodes(node) {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(nodes);
    return [node, ...nodes(node.props?.children)];
  }
  const button = (label) => nodes(tree).find((node) => node.type === "button" && node.props.accessibilityLabel === label);
  const press = (label) => { const found = button(label); assert.ok(found, label); if (!found.props.disabled) found.props.onPress(); render(); };
  render();
  return { changes, button, press, nodes: () => nodes(tree), sheet: () => nodes(tree).find((node) => node.type === "sheet") };
}

test("the current watch is selected initially; original and each rewatch have independent choices", () => {
  const ui = selector();
  ui.press("Choose watch: Rewatch 2 · Current");
  assert.equal(ui.sheet().props.visible, true);
  assert.ok(ui.button("Original watch"));
  assert.ok(ui.button("Rewatch 1"));
  assert.ok(ui.button("Rewatch 2 · Current").props.accessibilityState.selected);
  ui.press("Original watch");
  assert.deepEqual(ui.changes, ["s1"]);
  assert.equal(ui.sheet().props.visible, false);
  ui.press("Choose watch: Original watch");
  ui.press("Rewatch 1");
  ui.press("Choose watch: Rewatch 1");
  ui.press("Rewatch 2 · Current");
  assert.deepEqual(ui.changes, ["s1", "s2", null]);
});

test("a single original watch draws no picker: the dates beside it are that watch's", () => {
  const ui = selector({ currentSequence: 1 });
  assert.equal(ui.nodes().length, 0);
});

test("the watch selector cannot change while dates are saving", () => {
  const ui = selector({ disabled: true });
  ui.press("Choose watch: Rewatch 2 · Current");
  assert.equal(ui.sheet().props.visible, false);
  assert.deepEqual(ui.changes, []);
});

test("manga sessions use reading labels", () => {
  const ui = selector({ manga: true });
  ui.press("Choose read: Reread 2 · Current");
  ui.press("Original read");
  assert.deepEqual(ui.changes, ["s1"]);
});
