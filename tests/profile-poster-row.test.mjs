import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// Render a fixed (four-across) poster row and read the width of each place in it.
function places(count) {
  const output = ts.transpileModule(fs.readFileSync("src/components/profile-poster-row.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const modules = {
    react: { useRef: (value) => ({ current: value }) },
    "react/jsx-runtime": { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }), Fragment: "Fragment" },
    "react-native": { Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", View: "View" },
    "react-native-gesture-handler": { Gesture: { Native: () => ({}) }, GestureDetector: "GestureDetector" },
    "expo-router": { router: {} },
    "./cover-image": { CoverImage: "CoverImage" },
    "../data/app-data": { useCatalogData: () => ({ catalog: [] }), useLibraryData: () => ({ library: [] }) },
    "../design/ui": { useUI: () => ({ c: { surface: "#111", muted: "#888", accent: "#fc0" }, s: { small: {} } }) },
    "./poster-quick-actions": { usePosterQuickAction: () => null },
    "../design/drag-lock": { dragLockHandlers: {}, sidewaysScrollerGesture: (page) => ({ blocks: page }) },
  };
  const exports = {};
  vm.runInNewContext(output, { exports, require: (name) => modules[name] ?? {}, Math, Array });
  const items = Array.from({ length: count }, (_, i) => ({ id: i + 1, title: `Show ${i + 1}`, cover: `${i + 1}.jpg`, score: null }));
  const row = exports.ProfilePosterRow({ items, fixed: true });
  const children = [row.props.children].flat(2).filter(Boolean);
  // Pressable styles are functions of the press state.
  return { justify: row.props.style.justifyContent, widths: children.map((child) => (typeof child.props.style === "function" ? child.props.style({ pressed: false }) : child.props.style).width), posters: children.filter((child) => child.type === "Pressable").length };
}

test("a short row keeps its posters where a full row puts them, from the left", () => {
  const full = places(4);
  const one = places(1);
  assert.deepEqual(one.widths, full.widths, "four places either way, so the one poster sits in the first");
  assert.equal(one.posters, 1);
  assert.equal(places(3).widths.length, 4);
  assert.equal(full.posters, 4);
});
