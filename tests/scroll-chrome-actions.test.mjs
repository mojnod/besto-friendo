import { chromeBlurMock } from "./helpers/chart-mocks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/design/scroll-chrome.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;

function load(state) {
  const memos = [];
  const react = {
    createContext: (value) => ({ value }),
    useContext: (context) => context.value,
    useState: (initial) => [state[memos.length % 3] ?? initial, () => undefined],
    useRef: (initial) => ({ current: initial }),
    useCallback: (fn) => fn,
    useMemo: (fn) => { const value = fn(); memos.push(value); return value; },
    useLayoutEffect() {},
  };
  const jsx = (type, props) => ({ type, props });
  const sandbox = {
    exports: {}, Object, Math, Boolean,
    require: (name) => ({
      react,
      "react-native": { View: "View" },
      "react-native-reanimated": { default: {}, useAnimatedReaction() {}, useAnimatedScrollHandler: () => ({}), useAnimatedStyle: () => ({}), useDerivedValue: (fn) => ({ get value() { return fn(); } }), useSharedValue: (v) => ({ value: v }), withTiming: (v) => v },
      "react-native-worklets": { scheduleOnRN() {} },
      "expo-router": { useFocusEffect() {} },
      "./motion": { useReducedMotion: () => false },
      "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      "./chrome-blur": chromeBlurMock, "../design/chrome-blur": chromeBlurMock, "../../design/chrome-blur": chromeBlurMock,
      "react/jsx-runtime": { jsx, jsxs: jsx },
    })[name],
  };
  vm.runInNewContext(source, sandbox);
  return { ...sandbox.exports, memos };
}

test("the actions a scrolling screen reads do not change when the header hides or shows", () => {
  const first = load({ 0: false, 1: false, 2: false });
  const a = first.ScrollChromeProvider({ children: null, navigationHeight: 78 });
  const second = load({ 0: true, 1: true, 2: false });
  const b = second.ScrollChromeProvider({ children: null, navigationHeight: 78 });
  const actionsOf = (element) => element.props.value;
  const stateOf = (element) => element.props.children.props.value;
  assert.deepEqual(Object.keys(actionsOf(a)).sort(), ["navigationHeight", "navigationProgress", "offset", "progress", "registerScrollToTop", "scrollToTop", "scrolling", "scrollingToTop", "setHidden", "setOverImage", "setScrolled", "solid"]);
  assert.equal(stateOf(a).hidden, false);
  assert.equal(stateOf(b).hidden, true);
  assert.ok(!("scrolled" in actionsOf(b)) && !("hidden" in actionsOf(b)));
});

test("the actions are memoised on what does not change with scrolling", () => {
  const text = fs.readFileSync("src/design/scroll-chrome.tsx", "utf8");
  const line = text.split("\n").find((l) => l.includes("const actions = useMemo"));
  assert.ok(line && !/scrolled|hidden/.test(line.split("[progress")[1] ?? ""), "the actions' dependencies leave out scrolled and hidden");
});
