import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = file => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const shape = {};
vm.runInNewContext(compile("src/design/color-picker-shape.ts"), { exports: shape });
const nodes = tree => !tree || typeof tree !== "object" ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
function picker(initial = "#FF0000") {
  const hooks = [], effects = [], changes = [], gestures = [];
  let cursor = 0, dirty = false, tree, value = initial, disabled = false;
  const slot = make => hooks[cursor++] ??= make();
  const memo = (make, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, i) => dep !== cell.deps[i])) { cell.value = make(); cell.deps = deps; } return cell.value; };
  const react = {
    useState: initial => { const cell = slot(() => ({ value: typeof initial === "function" ? initial() : initial })); return [cell.value, next => { cell.value = typeof next === "function" ? next(cell.value) : next; dirty = true; }]; },
    useRef: current => slot(() => ({ current })), useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: (fn, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, i) => dep !== cell.deps[i])) { cell.deps = deps; effects.push(fn); } },
  };
  const jsx = (type, props) => ({ type, props });
  const exports = {};
  const modules = { react, "react/jsx-runtime": { jsx, jsxs: jsx }, "react-native": { View: "View", PanResponder: { create: callbacks => ({ panHandlers: callbacks }) } }, "expo-linear-gradient": { LinearGradient: "Gradient" }, "./custom-theme": { foreground: () => "#FFFFFF" }, "./color-picker-shape": shape };
  vm.runInNewContext(compile("src/design/color-picker.tsx"), { exports, require: name => modules[name] });
  const render = () => {
    do {
      dirty = false; cursor = 0;
      tree = exports.ColorPicker({ value, disabled, onChange: color => { value = color; changes.push(color); }, onGestureStart: () => gestures.push("start"), onGestureEnd: () => gestures.push("end") });
      effects.splice(0).forEach(fn => fn());
    } while (dirty);
    return tree;
  };
  const control = label => nodes(render()).find(node => node.props?.accessibilityLabel === label);
  const square = () => control("Color saturation and brightness");
  const hue = () => control("Color hue");
  const layout = (width = 360, height = 112) => { square().props.onLayout({ nativeEvent: { layout: { width, height } } }); hue().props.onLayout({ nativeEvent: { layout: { width } } }); };
  const drag = (node, x, y = 0) => { node.props.onPanResponderGrant({ nativeEvent: { locationX: x, locationY: y } }); node.props.onPanResponderRelease(); render(); };
  return { changes, gestures, render, square, hue, layout, drag, color: () => value,
    external: next => { value = next; render(); }, disable: () => { disabled = true; render(); } };
}

test("hue selection at black survives until brightness is raised again", () => {
  const p = picker(); p.layout();
  p.drag(p.square(), 360, 112); assert.equal(p.color(), "#000000");
  p.drag(p.hue(), 180); assert.equal(p.color(), "#000000", "the hue strip must not invent brightness");
  assert.equal(p.hue().props.accessibilityValue.now, 180);
  p.drag(p.square(), 360, 0); assert.equal(p.color(), "#00FFFF");
});
test("a hue chosen on gray is retained when saturation is raised", () => {
  const p = picker("#808080"); p.layout();
  p.drag(p.hue(), 270); assert.equal(p.color(), "#808080");
  assert.equal(p.hue().props.accessibilityValue.now, 270);
  p.drag(p.square(), 360, 0); assert.equal(p.color(), "#8000FF");
});
test("external HEX changes and Undo update the hue even when returning to a previously emitted color", () => {
  const p = picker("#00FF00"); p.layout(); p.drag(p.hue(), 0);
  assert.equal(p.color(), "#FF0000");
  p.external("#0000FF"); assert.equal(p.hue().props.accessibilityValue.now, 240);
  p.external("#FF0000"); assert.equal(p.hue().props.accessibilityValue.now, 0);
});
test("the saturation square uses its measured size and clamps drags at every edge", () => {
  const p = picker(); p.layout(200, 200);
  p.drag(p.square(), 0, 100); assert.equal(p.color(), "#808080");
  p.drag(p.square(), -100, -100); assert.equal(p.color(), "#FFFFFF");
  p.drag(p.square(), 300, 300); assert.equal(p.color(), "#000000");
  assert.deepEqual(p.gestures, ["start", "end", "start", "end", "start", "end"]);
});
test("disabled pickers ignore both touch and accessibility changes", () => {
  const p = picker(); p.layout(); p.disable();
  assert.equal(p.hue().props.onStartShouldSetPanResponder(), false);
  p.drag(p.hue(), 120); p.drag(p.square(), 0, 112);
  p.hue().props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
  p.square().props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
  assert.deepEqual(p.changes, []);
});
