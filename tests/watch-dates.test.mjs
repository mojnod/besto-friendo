import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function calendar(startDate = "2024-02-28", endDate = "2024-03-01") {
  const states = []; let cursor = 0; let tree; const changes = [];
  const jsx = (type, props) => ({ type, props });
  const modules = {
    react: { useState(initial) { const index = cursor++; if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial; return [states[index], (value) => { states[index] = value; }]; } },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { Keyboard: { dismiss() {} }, useWindowDimensions: () => ({ height: 800 }), Pressable: "button", ScrollView: "scroll", Text: "text", View: "view" },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) },
    "../design/ui": { Icon: "icon", useUI: () => ({ c: {}, s: {} }) },
    "./sheet-modal": { SheetModal: "sheet" },
  };
  const code = ts.transpileModule(fs.readFileSync("src/components/watch-dates.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: (name) => modules[name], Date });
  function render() { cursor = 0; tree = exports.WatchDates({ startDate, endDate, onStartChange: value => changes.push(["start", value]), onEndChange: value => changes.push(["end", value]), error: null }); }
  function visit(node) { if (!node || typeof node !== "object") return []; if (Array.isArray(node)) return node.flatMap(visit); return [node, ...visit(node.props?.children)]; }
  const nodes = () => visit(tree);
  function press(label) { const button = nodes().find(node => node.type === "button" && (node.props.accessibilityLabel === label || node.props.children?.props?.children === label)); assert.ok(button, `Missing button ${label}`); button.props.onPress(); render(); }
  render();
  return { changes, press, nodes, sheet: () => nodes().find(node => node.type === "sheet") };
}

test("opening and cancelling the calendar preserves watch dates", () => {
  const ui = calendar();
  ui.press("Watch start date: 2024-02-28");
  assert.equal(ui.sheet().props.visible, true);
  ui.press("Cancel date selection");
  assert.equal(ui.sheet().props.visible, false);
  assert.deepEqual(ui.changes, []);
});

test("the leap-day calendar updates only the chosen date and closes", () => {
  const ui = calendar();
  ui.press("Watch start date: 2024-02-28");
  ui.press(new Date(2024, 1, 29, 12).toLocaleDateString(undefined, { dateStyle: "full" }));
  assert.deepEqual(ui.changes, [["start", "2024-02-29"]]);
  assert.equal(ui.sheet().props.visible, false);
});

test("month navigation handles December to January and clear targets the end date", () => {
  const ui = calendar("2024-12-01", "2024-12-31");
  ui.press("Watch end date: 2024-12-31");
  ui.press("Next month");
  ui.press(new Date(2025, 0, 1, 12).toLocaleDateString(undefined, { dateStyle: "full" }));
  assert.deepEqual(ui.changes, [["end", "2025-01-01"]]);
  ui.press("Watch end date: 2024-12-31");
  ui.press("Clear date");
  assert.deepEqual(ui.changes[1], ["end", ""]);
});

test("every month is six rows of seven equal cells, so Saturdays have their column and the sheet keeps its height", () => {
  const ui = calendar("2026-10-03", "");
  ui.press("Watch start date: 2026-10-03");
  for (const month of [0, 1, 2]) {
    if (month) ui.press("Next month");
    const weeks = ui.nodes().filter((node) => node.type === "view" && Array.isArray(node.props.children) && node.props.children.length === 7
      && node.props.children.every((cell) => cell.props.style?.flex === 1 || typeof cell.props.style === "function"));
    assert.equal(weeks.length, 6, `month ${month}`);
    for (const week of weeks) for (const cell of week.props.children) {
      const style = typeof cell.props.style === "function" ? cell.props.style({ pressed: false }) : cell.props.style;
      assert.equal(style.flex, 1); assert.equal(style.height, 48); assert.equal(style.width, undefined);
    }
  }
  // October 2026 starts on a Thursday; the 3rd is the first week's Saturday.
  ui.press("Previous month"); ui.press("Previous month");
  const first = ui.nodes().filter((node) => node.type === "view" && Array.isArray(node.props.children) && node.props.children.length === 7)[1];
  assert.match(first.props.children[6].props.accessibilityLabel, /Saturday, October 3, 2026/);
});
