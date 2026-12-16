import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const jsx = (type, props) => ({ type, props });
const tick = () => new Promise((resolve) => setImmediate(resolve));
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children)];
}
function settings(saved = Promise.resolve(4)) {
  const cells = [], effects = [], writes = [], ratings = [];
  let index = 0;
  const slot = (create) => { const at = index++; return cells[at] ?? (cells[at] = create()); };
  const react = {
    useState: (initial) => { const cell = slot(() => ({ value: initial })); return [cell.value, (value) => { cell.value = value; }]; },
    useEffect: (effect) => { const cell = slot(() => ({ mounted: false })); if (!cell.mounted) { cell.mounted = true; effects.push(effect); } },
  };
  const modules = {
    react, "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": Object.fromEntries(["View", "Text", "ScrollView", "Pressable", "Switch"].map((name) => [name, name])),
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "../components/screen-header": { ScreenHeader: "ScreenHeader" },
    "expo-router": { router: {} },
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), Icon: "Icon" },
    "../data/library-layout": { DEFAULT_LIBRARY_COLUMNS: 4 },
    "../data/library-preferences": { defaultLibraryPreferences: { showRatings: true }, loadLibraryPreferences: async () => ({ showRatings: false }), loadLibraryColumns: () => saved, saveLibraryColumns: (value) => writes.push(value), saveLibraryPreferences: (value) => ratings.push(value) },
    "../data/search-preferences": { defaultSearchPreferences: { showTitles: false }, loadSearchPreferences: async () => ({ showTitles: false }) },
    "../data/score-format": { SCORE_FORMATS: ["POINT_100", "POINT_10_DECIMAL", "POINT_10", "POINT_5", "POINT_3"], SCORE_FORMAT_LABELS: {}, useScoreFormat: () => "POINT_10_DECIMAL" },
    "../data/session": { currentSession: () => null, saveScoreFormat: async () => undefined },
    "../data/app-data": { useLibraryData: () => ({ refreshLibrary: async () => undefined }), useNoticeActions: () => ({ showNotice() {} }) },
    "../data/error-message": { messageOf: (_cause, fallback) => fallback },
    "../data/episode-reaction-prompt": { useEpisodePromptSetting: () => [true, () => {}] },
    "../data/use-page-preference": { usePagePreference: (key) => {
      const [value, setValue] = react.useState(key === "showPosterStatuses");
      return [value, (next) => { setValue(next); ratings.push({ key, value: next }); }];
    } },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/app/library-settings.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, { exports, require: (name) => modules[name] });
  const render = () => { index = 0; const tree = exports.default(); effects.splice(0).forEach((effect) => effect()); return tree; };
  const radio = (tree, count) => nodes(tree).find((node) => node.props?.accessibilityLabel === `${count} posters per row`);
  return { render, radio, writes, ratings };
}

test("Settings shows the saved density, persists a new choice, and keeps rating visibility separate", async () => {
  const s = settings(); s.render(); await tick(); let tree = s.render();
  assert.equal(s.radio(tree, 4).props.accessibilityState.checked, true);
  s.radio(tree, 2).props.onPress(); tree = s.render();
  assert.equal(s.radio(tree, 2).props.accessibilityState.checked, true);
  assert.equal(s.radio(tree, 4).props.accessibilityState.checked, false);
  assert.deepEqual(s.writes, [2]); assert.deepEqual(s.ratings, []);
  const toggle = nodes(tree).find((node) => node.props?.accessibilityLabel === "Show your score on posters");
  assert.equal(toggle.props.value, false);
  toggle.props.onValueChange(true);
  assert.deepEqual(s.ratings[0], { key: "showPosterScores", value: true });
  const statuses = nodes(tree).find(node => node.props?.accessibilityLabel === "Show your status on posters");
  assert.equal(statuses.props.value, true);
  statuses.props.onValueChange(false);
  assert.deepEqual(s.ratings[1], { key: "showPosterStatuses", value: false });
  assert.deepEqual(s.writes, [2]);
});

test("density controls wait for storage so a delayed load cannot undo a new choice", async () => {
  let resolve;
  const s = settings(new Promise((done) => { resolve = done; }));
  let tree = s.render();
  for (const count of [2, 3, 4, 5]) assert.equal(s.radio(tree, count).props.disabled, true);
  resolve(5); await tick(); tree = s.render();
  assert.equal(s.radio(tree, 5).props.accessibilityState.checked, true);
  assert.equal(s.radio(tree, 2).props.disabled, false);
  s.radio(tree, 2).props.onPress(); tree = s.render();
  assert.equal(s.radio(tree, 2).props.accessibilityState.checked, true);
});
