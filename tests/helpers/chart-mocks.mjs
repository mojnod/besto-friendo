import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

/** Stand-ins for what the chart components import, so a component can be called as a plain function in a test. */
export const transpile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;

/** A data module (no React Native imports), loaded for real. */
export function loadModule(file, requires = {}) {
  const exports = {};
  vm.runInNewContext(transpile(file), { exports, require: (name) => requires[name] ?? {}, Number, Math, Array, Map, Set, Date, String, Promise, Intl });
  return exports;
}

export const reactMock = {
  useState: (init) => [typeof init === "function" ? init() : init, () => undefined],
  useMemo: (fn) => fn(),
  memo: (fn) => fn,
  useCallback: (fn) => fn,
  useEffect: () => undefined,
  useRef: (value) => ({ current: value }),
};

const value = { interpolate: () => value };

/** `picked` is the index the (stubbed) tap picker reports, or null for nothing tapped. */
export function chartMotionMock({ picked = null } = {}) {
  return {
    useIntro: () => value,
    introWindow: () => value,
    useSweep: () => value,
    sweepOpacity: () => value,
    useTapPicker: () => ({ picked, gesture: {} }),
  };
}

export const reactNativeMock = {
  Text: "Text", View: "View", Pressable: "Pressable",
  Animated: { View: "View", Text: "Text" },
  PixelRatio: { get: () => 2, roundToNearestPixel: (value) => Math.round(value * 2) / 2 },
};

export const jsxRuntime = { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }) };

/** The text of every Text node in a rendered tree, children flattened. */
export function textsOf(tree) {
  const texts = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === "Text") texts.push([node.props.children].flat(Infinity).map((child) => typeof child === "object" && child ? [child.props?.children].flat(Infinity).join("") : child).join(""));
    walk(node.props?.children);
  };
  walk(tree);
  return texts;
}

/** design/chrome-blur with the glass off, so screens under test draw their plain solid bars. */
export const chromeBlurMock = {
  ChromeBackdrop: "ChromeBackdrop",
  ChromeBlurTarget: "ChromeBlurTarget",
  ChromeBlurProvider: "ChromeBlurProvider",
  useChromeGlass: () => false,
  setChromeBlurPaused: () => {},
};
