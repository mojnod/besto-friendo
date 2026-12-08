import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/design/motion.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const sandbox = {
  exports: {}, Promise, Math, Date,
  require: (name) => ({
    react: { createContext: (v) => ({ v }), useContext: (c) => c.v, useCallback: (f) => f, useEffect() {}, useMemo: (f) => f(), useRef: (v) => ({ current: v }), useState: (v) => [typeof v === "function" ? v() : v, () => {}] },
    "@react-native-async-storage/async-storage": { default: {} },
    "react-native": { AccessibilityInfo: {}, Animated: {}, Easing: {}, Platform: { OS: "android" }, View: "View" },
    "react/jsx-runtime": { jsx: () => null, jsxs: () => null },
  })[name],
};
vm.runInNewContext(source, sandbox);
const { reducedMotionFor, animationsOffFromStorage } = sandbox.exports;

test("animation is off when the phone asks for less motion or the member turned it off", () => {
  assert.equal(reducedMotionFor(false, false), false);
  assert.equal(reducedMotionFor(true, false), true);
  assert.equal(reducedMotionFor(false, true), true);
  assert.equal(reducedMotionFor(true, true), true);
});

test("only an explicit off in storage turns animation off", () => {
  assert.equal(animationsOffFromStorage("off"), true);
  assert.equal(animationsOffFromStorage("on"), false);
  assert.equal(animationsOffFromStorage(null), false);
  assert.equal(animationsOffFromStorage("junk"), false);
});
