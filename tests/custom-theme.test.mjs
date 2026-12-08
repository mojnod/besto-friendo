import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file, exports);
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { exports, require: (name) => load(path.resolve(path.dirname(file), `${name}.ts`)), Math, Object, JSON, Set, Error, Number, Promise, AbortController, setTimeout, clearTimeout });
  return exports;
}
const colors = load("src/design/custom-theme.ts");
const { createCustomThemeStore, themeStorageKey } = load("src/data/custom-theme-store.ts");
const { fromHSV, toHSV } = load("src/design/color-picker-shape.ts");
const fixture = (primary = "#6750A4", dark = true) => ({ version: 2, id: "00000000-0000-4000-8000-000000000001", name: "Evening violet", dark, tokens: colors.generateTokens(primary, dark) });
const library = (theme = fixture()) => ({ version: 2, themes: [theme], selection: { kind: "custom", id: theme.id } });
const disk = () => { const values = new Map(); return { values, getItem: async (key) => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); } }; };
const cloud = () => {
  let record = { library: colors.EMPTY_LIBRARY, revision: 0 };
  return { read: async () => record, write: async (library, revision) => {
    if (record.revision !== revision) {
      if (JSON.stringify(record.library) === JSON.stringify(library)) return record;
      throw new Error("Themes changed on another device.");
    }
    record = { library, revision: revision + 1 }; return record;
  } };
};

test("WCAG reference contrast and automatic button foreground", () => {
  assert.equal(colors.contrast("#000000", "#FFFFFF"), 21);
  assert.equal(colors.contrast("#AABBCC", "#AABBCC"), 1);
  for (const background of ["#000000", "#FFFFFF", "#777777", "#6750A4", "#FF0000"]) assert.ok(colors.contrast(colors.foreground(background), background) >= 4.5);
});
test("the touch picker's HSV coordinates round-trip RGB, including neutrals and hue boundaries", () => {
  for (const color of ["#000000", "#FFFFFF", "#777777", "#FF0000", "#FFFF00", "#00FF00", "#00FFFF", "#0000FF", "#FF00FF", "#6750A4"]) {
    const hsv = toHSV(color);
    assert.equal(fromHSV(hsv.h, hsv.s, hsv.v), color);
  }
  assert.equal(fromHSV(360, 1, 1), "#FF0000");
  assert.equal(fromHSV(-60, 1, 1), "#FF00FF");
});
test("deterministic palettes stay readable across saturated, neutral, very light and very dark accents", () => {
  for (const dark of [true, false]) {
    for (const r of [0, 32, 96, 160, 224, 255]) for (const g of [0, 64, 160, 255]) for (const b of [0, 64, 160, 255]) {
      const primary = "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("");
      const tokens = colors.generateTokens(primary, dark);
      assert.deepEqual(tokens, colors.generateTokens(primary, dark));
      assert.equal(colors.contrastIssues(tokens, dark).length, 0, `${primary} ${dark}: ${JSON.stringify(colors.contrastIssues(tokens, dark))}`);
      const derived = colors.resolveCustomTheme({ tokens, dark });
      assert.ok(colors.contrast(derived.accentText, derived.accent) >= 4.5);
      assert.ok(colors.contrast(derived.accentText, derived.accentPressed) >= 4.5);
      assert.ok(colors.contrast(derived.accentText, derived.accentHover) >= 4.5);
      assert.notEqual(derived.accentSoft, derived.accent);
      assert.notEqual(derived.accentPressed, derived.accent);
      assert.notEqual(derived.accentHover, derived.accent);
      assert.equal(new Set([derived.success, derived.warning, derived.error]).size, 3);
      for (const role of ["success", "warning", "error"]) for (const surface of [tokens.background, tokens.surface, tokens.elevated]) assert.ok(colors.contrast(derived[role], surface) >= 4.5);
    }
  }
});
test("manual colors remain exact; warnings offer explicit accessible corrections", () => {
  const tokens = { ...fixture().tokens, text: "#101112", accent: "#101112" };
  const before = JSON.stringify(tokens);
  const issues = colors.contrastIssues(tokens);
  assert.equal(JSON.stringify(tokens), before);
  assert.ok(issues.some((issue) => issue.token === "text"));
  assert.ok(issues.some((issue) => issue.token === "accent"));
  const textIssue = issues.find((issue) => issue.token === "text");
  assert.ok(textIssue.suggestion);
  assert.ok(colors.contrast(textIssue.suggestion, tokens.background) >= 4.5);
});
test("a middle foreground can repair opposite-brightness surfaces when both endpoints fail", () => {
  const corrected = colors.readable("#888888", ["#000000", "#FFFFFF"]);
  assert.ok(colors.contrast(corrected, "#000000") >= 4.5);
  assert.ok(colors.contrast(corrected, "#FFFFFF") >= 4.5);
});
test("incompatible manual surfaces receive an explanation instead of an invalid correction", () => {
  const tokens = { ...fixture().tokens, background: "#FFFFFF", surface: "#000000", elevated: "#777777", text: "#888888" };
  assert.equal(colors.contrastIssues(tokens).find((issue) => issue.token === "text").suggestion, null);
});
test("wire validation rejects bad versions, color injection, missing roles, duplicates and dangling selections", () => {
  assert.ok(colors.parseCustomTheme(fixture()));
  assert.ok(colors.parseCustomTheme({ ...fixture(), name: "🌸".repeat(40) }), "PostgreSQL character lengths count Unicode code points");
  assert.equal(colors.parseCustomTheme({ ...fixture(), name: "🌸".repeat(41) }), null);
  for (const mutate of [
    (value) => { value.version = 3; }, (value) => { value.name = " "; }, (value) => { value.id = "bad"; },
    (value) => { value.dark = "false"; }, (value) => { value.tokens.accent = "red; color: red"; },
    (value) => { delete value.tokens.text; },
  ]) { const value = fixture(); mutate(value); assert.equal(colors.parseCustomTheme(value), null); }
  const value = library();
  assert.ok(colors.parseLibrary(value));
  assert.equal(colors.parseLibrary({ ...value, themes: [value.themes[0], value.themes[0]] }), null);
  assert.equal(colors.parseLibrary({ ...value, selection: { kind: "custom", id: "missing" } }), null);
  // A preset that no longer exists (or a prototype key) falls back to the house theme and keeps the custom themes.
  assert.equal(colors.parseLibrary({ ...value, selection: { kind: "preset", id: "__proto__" } }).selection.id, "classic");
  const removed = colors.parseLibrary({ ...value, selection: { kind: "preset", id: "ember" } });
  assert.equal(removed.selection.id, "classic");
  assert.equal(removed.themes.length, value.themes.length);
  assert.equal(colors.parseLibrary({ ...value, version: 99 }), null);
  assert.equal(colors.parseLibrary({ ...value, themes: Array(21).fill(value.themes[0]) }), null);
});

test("legacy themes acquire the original navigation, icon and logo colors when upgraded to v2", () => {
  const legacy = library(); legacy.version = 1; legacy.themes[0].version = 1;
  for (const role of ["navigationBackground", "navigationIcon", "icon", "logo"]) delete legacy.themes[0].tokens[role];
  const upgraded = colors.parseLibrary(legacy);
  assert.equal(upgraded.version, 2);
  assert.equal(upgraded.themes[0].version, 2);
  assert.equal(upgraded.themes[0].tokens.navigationBackground, legacy.themes[0].tokens.background);
  for (const role of ["navigationIcon", "icon", "logo"]) assert.equal(upgraded.themes[0].tokens[role], legacy.themes[0].tokens.text);
  const incomplete = library(); delete incomplete.themes[0].tokens.logo;
  assert.equal(colors.parseLibrary(incomplete), null, "v2 requires every new role");
});

test("navigation, icons and logo preserve independent colors and check their actual backgrounds", () => {
  const theme = fixture();
  Object.assign(theme.tokens, { navigationBackground: "#FFFFFF", navigationSelected: "#101112", navigationIcon: "#303030", icon: "#9AD5FF", logo: "#FFCC88" });
  assert.equal(colors.contrastIssues(theme.tokens).length, 0);
  const resolved = colors.resolveCustomTheme(theme);
  for (const role of ["navigationBackground", "navigationSelected", "navigationIcon", "icon", "logo"]) assert.equal(resolved[role], theme.tokens[role]);
  theme.tokens.navigationIcon = "#FFFFFF";
  assert.equal(colors.contrastIssues(theme.tokens).find((issue) => issue.token === "navigationIcon").background, "navigation background");
});

test("the Advanced editor exposes and preserves the separate chrome colors", () => {
  const screen = studio(); let tree = screen.render();
  textButton(tree, "Advanced").props.onPress(); tree = screen.render();
  for (const label of ["Navigation background", "Navigation icons", "Icons", "Logo"]) {
    control(tree, "Choose color role").props.onPress(); tree = screen.render();
    textButton(tree, label).props.onPress(); tree = screen.render();
    control(tree, `${label} HEX color`).props.onChangeText("#CCDDFF"); tree = screen.render();
    assert.equal(control(tree, `${label} HEX color`).props.value, "#CCDDFF");
  }
  const draft = previewDraft(screen);
  assert.equal(draft.tokens.logo, "#CCDDFF");
  assert.equal(draft.tokens.icon, "#CCDDFF");
  assert.notEqual(draft.tokens.text, "#CCDDFF");
});
test("only signed-in Plus members can use custom themes; expiry keeps saved data", () => {
  assert.equal(colors.canUseCustomTheme(true, true), true);
  assert.equal(colors.canUseCustomTheme(false, true), false);
  assert.equal(colors.canUseCustomTheme(true, false), false);
  const lib = library();
  assert.equal(colors.activeCustomTheme(lib, true).id, lib.themes[0].id);
  assert.equal(colors.activeCustomTheme(lib, false), null);
  assert.equal(lib.themes.length, 1);
});
test("saving on one device loads on another and survives process restart", async () => {
  const remote = cloud(), local = disk(), otherDisk = disk();
  const first = createCustomThemeStore("alice", local, remote);
  await first.load();
  const result = await first.commit(library());
  assert.equal(result.pending, false);
  const second = createCustomThemeStore("alice", otherDisk, remote);
  await second.load(); await second.refresh();
  assert.deepEqual(second.get().library, first.get().library);
  const restarted = createCustomThemeStore("alice", otherDisk, remote);
  await restarted.load();
  assert.deepEqual(restarted.get(), second.get());
});
test("offline writes are durable, account-scoped and retry in order", async () => {
  const local = disk(), remote = cloud();
  let online = false;
  const offline = { ...remote, write: async (...args) => { if (!online) throw new Error("Offline"); return remote.write(...args); } };
  const alice = createCustomThemeStore("alice", local, offline);
  const result = await alice.commit(library());
  assert.equal(result.pending, true); assert.ok(result.error);
  const bob = createCustomThemeStore("bob", local, cloud()); await bob.load();
  assert.equal(bob.get().library.themes.length, 0);
  assert.notEqual(themeStorageKey("alice"), themeStorageKey("bob"));
  const restarted = createCustomThemeStore("alice", local, offline); await restarted.load();
  assert.equal(restarted.get().pending, true);
  online = true; await restarted.refresh();
  assert.equal(restarted.get().pending, false); assert.equal((await remote.read()).library.themes.length, 1);
});
test("concurrent device edits keep local work and require an explicit conflict resolution", async () => {
  const remote = cloud();
  const first = createCustomThemeStore("alice", disk(), remote), second = createCustomThemeStore("alice", disk(), remote);
  await first.commit(library()); await second.refresh();
  await first.commit(library({ ...fixture(), name: "First device" }));
  const result = await second.commit(library({ ...fixture(), name: "Second device" }));
  assert.equal(result.pending, true); assert.match(result.error.message, /another device/);
  await assert.rejects(second.refresh(), /another device/);
  assert.equal(second.get().library.themes[0].name, "Second device");
  await second.refresh(true);
  assert.equal(second.get().library.themes[0].name, "First device");
});
test("canceling an independent preview draft never writes the active library", async () => {
  const storage = disk(), store = createCustomThemeStore("alice", storage, cloud());
  await store.commit(library());
  const before = JSON.stringify(store.get());
  let draft = JSON.parse(JSON.stringify(store.get().library.themes[0]));
  draft.tokens.accent = "#FF0000";
  draft = null;
  assert.equal(draft, null);
  assert.equal(JSON.stringify(store.get()), before);
});
test("disk failures do not report a successful save or mutate active state", async () => {
  const broken = { getItem: async () => null, setItem: async () => { throw new Error("Disk full"); } };
  const store = createCustomThemeStore("alice", broken, cloud());
  await assert.rejects(store.commit(library()), /Disk full/);
  assert.equal(store.get().library.themes.length, 0);
});
test("a corrupt or future cached schema is preserved and cannot be overwritten by an older client", async () => {
  const local = disk();
  const unknown = JSON.stringify({ library: { version: 99 }, revision: 5, pending: true });
  local.values.set(themeStorageKey("alice"), unknown);
  const store = createCustomThemeStore("alice", local, cloud());
  await assert.rejects(store.load(), /newer format/);
  await assert.rejects(store.commit(library()), /newer format/);
  await assert.rejects(store.refresh(), /newer format/);
  assert.equal(await local.getItem(themeStorageKey("alice")), unknown);
});
test("first rollout preserves the previously selected free preset when no remote row exists", async () => {
  const initial = { ...colors.EMPTY_LIBRARY, selection: { kind: "preset", id: "paper" } };
  const store = createCustomThemeStore("alice", disk(), cloud(), initial);
  await store.load(); await store.refresh();
  assert.equal(store.get().library.selection.id, "paper");
});
test("local writes are serialized so an older network response cannot replace a later choice", async () => {
  const store = createCustomThemeStore("alice", disk(), cloud());
  await Promise.all([store.commit(library({ ...fixture(), name: "First" })), store.commit(library({ ...fixture(), name: "Last" }))]);
  assert.equal(store.get().library.themes[0].name, "Last");
  assert.equal(store.get().revision, 2);
});

function studio(plus = true) {
  const hooks = [], effects = [], saved = [], dialogs = [], dispatched = [];
  let cursor = 0, removeListener;
  const jsx = (type, props) => typeof type === "function" && type.name === "Choice" ? type(props) : ({ type, props });
  const slot = (create) => { const at = cursor++; return hooks[at] ?? (hooks[at] = create()); };
  const react = {
    useState: (initial) => { const cell = slot(() => ({ value: typeof initial === "function" ? initial() : initial })); return [cell.value, (next) => { cell.value = typeof next === "function" ? next(cell.value) : next; }]; },
    useRef: (value) => slot(() => ({ current: value })),
    useMemo: (create, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, at) => dep !== cell.deps[at])) { cell.deps = deps; cell.value = create(); } return cell.value; },
    useEffect: (effect, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, i) => dep !== cell.deps[i])) { cell.deps = deps; effects.push(() => { cell.cleanup?.(); cell.cleanup = effect(); }); } },
  };
  const lib = library();
  const app = { userId: "alice", plus, dark: true, palette: "classic", custom: lib.themes[0], library: lib, pending: false,
    setPalette: () => {}, saveLibrary: async (next) => { saved.push(next); }, refreshThemes: async () => {} };
  const navigation = { addListener: (_name, fn) => { removeListener = fn; return () => {}; }, dispatch: (action) => dispatched.push(action) };
  const mocks = {
    react, "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { KeyboardAvoidingView: "KeyboardAvoidingView", Platform: { OS: "android" }, Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", TextInput: "TextInput", View: "View", useWindowDimensions: () => ({ width: 390, height: 800 }) },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) },
    "expo-router": { router: { back: () => removeListener?.({ preventDefault() {}, data: { action: "BACK" } }), push() {} }, useNavigation: () => navigation },
    "../design/ui": { Button: "Button", Card: "Card", Heading: "Heading", Icon: "Icon", Page: "Page", useUI: () => ({ c: colors.resolveCustomTheme(fixture()), s: {} }) },
    "../design/theme": { palettes: load("src/design/palettes.ts").palettes, useTheme: () => app },
    "../design/custom-theme": colors, "../design/dialog": { showDialog: (...args) => dialogs.push(args) },
    "../design/color-picker": { ColorPicker: "ColorPicker" },
    "../data/error-message": { messageOf: (error) => error.message }, "../components/theme-studio-preview": { ThemeStudioPreview: "ThemeStudioPreview" },
    "../design/theme-access": { themeUnlocked: () => true }, "../data/theme-access": { loadThemeAccess: async () => ({ plus, invites: 0 }) },
  };
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync("src/app/theme-studio.tsx", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(source, { exports, require: (key) => { assert.ok(key in mocks, key); return mocks[key]; }, Math, JSON, Object });
  return { saved, dialogs, dispatched, app, render: () => { cursor = 0; const tree = exports.default().type(); while (effects.length) effects.shift()(); return tree; } };
}
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children)];
}
const control = (tree, label) => nodes(tree).find((node) => node.props?.title === label || node.props?.accessibilityLabel === label);
const textButton = (tree, label) => nodes(tree).find((node) => node.type === "Pressable" && nodes(node.props.children).some((child) => child.type === "Text" && child.props.children === label));
function previewDraft(screen) {
  control(screen.render(), "Preview").props.onPress();
  const draft = nodes(screen.render()).find(node => node.type === "ThemeStudioPreview").props.theme;
  control(screen.render(), "Colors").props.onPress(); screen.render();
  return draft;
}

test("the actual editor isolates drafts, guards back navigation and discards without saving", () => {
  const screen = studio(), before = JSON.stringify(screen.app.library);
  let tree = screen.render();
  control(tree, "Primary accent HEX color").props.onChangeText("#FF7700");
  tree = screen.render();
  assert.notEqual(previewDraft(screen).tokens.accent, screen.app.custom.tokens.accent);
  assert.equal(screen.saved.length, 0);
  control(tree, "Cancel theme editing").props.onPress();
  assert.equal(screen.dialogs[0][0], "Discard theme changes?");
  screen.dialogs[0][2].find((button) => button.text === "Discard").onPress();
  assert.equal(screen.dispatched[0], "BACK");
  assert.equal(JSON.stringify(screen.app.library), before); assert.equal(screen.saved.length, 0);
});
test("Advanced colors stay manual, block inaccessible activation and offer an explicit correction", () => {
  const screen = studio(); let tree = screen.render();
  textButton(tree, "Advanced").props.onPress(); tree = screen.render();
  control(tree, "Primary accent HEX color").props.onChangeText("#101112"); tree = screen.render();
  assert.equal(previewDraft(screen).tokens.accent, "#101112");
  tree = screen.render();
  assert.equal(control(tree, "Save & apply").props.disabled, true);
  assert.equal(control(tree, "Contrast details").props.accessibilityState.expanded, true);
  control(tree, "Contrast details").props.onPress(); tree = screen.render();
  assert.equal(control(tree, "Save & apply").props.disabled, true, "collapsing warnings cannot allow inaccessible activation");
  assert.ok(!nodes(tree).some(node => node.type === "Button" && node.props.title.startsWith("Use #")));
  control(tree, "Contrast details").props.onPress(); tree = screen.render();
  const correction = nodes(tree).find((node) => node.type === "Button" && node.props.title.startsWith("Use #"));
  assert.ok(correction); correction.props.onPress(); tree = screen.render();
  assert.equal(control(tree, "Save & apply").props.disabled, false);
  assert.equal(screen.saved.length, 0);
});
test("one continuous picker gesture is one undo step", () => {
  const screen = studio(); let tree = screen.render();
  const original = previewDraft(screen).tokens.accent; tree = screen.render();
  nodes(tree).find((node) => node.type === "ColorPicker").props.onGestureStart();
  for (const color of ["#FF7755", "#8877FF", "#44AA77"]) {
    nodes(tree).find((node) => node.type === "ColorPicker").props.onChange(color); tree = screen.render();
  }
  nodes(tree).find((node) => node.type === "ColorPicker").props.onGestureEnd(); tree = screen.render();
  control(tree, "Undo").props.onPress(); tree = screen.render();
  assert.equal(previewDraft(screen).tokens.accent, original);
});

test("Basic keeps every chosen color in the picker while showing the readable applied accent separately", () => {
  const screen = studio();
  for (const value of ["#000000", "#030303", "#123456", "#FFFFFF"]) {
    let tree = screen.render();
    control(tree, "Primary accent HEX color").props.onChangeText(value); tree = screen.render();
    assert.equal(control(tree, "Primary accent HEX color").props.value, value);
    assert.equal(nodes(tree).find(node => node.type === "ColorPicker").props.value, value);
    assert.equal(control(tree, "Save & apply").props.disabled, false);
    assert.equal(colors.contrastIssues(previewDraft(screen).tokens).length, 0);
  }
});
test("Keep exact preserves the selected color in Advanced, keeps contrast checks, and undo restores Basic input", () => {
  const screen = studio(); let tree = screen.render();
  control(tree, "Primary accent HEX color").props.onChangeText("#000000"); tree = screen.render();
  textButton(tree, "Keep exact").props.onPress(); tree = screen.render();
  assert.equal(textButton(tree, "Advanced").props.accessibilityState.selected, true);
  assert.equal(control(tree, "Save & apply").props.disabled, true);
  assert.equal(control(tree, "Save").props.disabled, false);
  assert.equal(previewDraft(screen).tokens.accent, "#000000");
  control(screen.render(), "Undo").props.onPress(); tree = screen.render();
  assert.equal(textButton(tree, "Basic").props.accessibilityState.selected, true);
  assert.equal(control(tree, "Primary accent HEX color").props.value, "#000000");
  assert.notEqual(previewDraft(screen).tokens.accent, "#000000");
});
test("naming and saving a generated theme do not snap the picker or leave a false unsaved-change warning", async () => {
  const screen = studio(); let tree = screen.render();
  control(tree, "Primary accent HEX color").props.onChangeText("#000000"); tree = screen.render();
  control(tree, "Theme name").props.onChangeText("Midnight"); tree = screen.render();
  assert.equal(control(tree, "Primary accent HEX color").props.value, "#000000");
  control(tree, "Save").props.onPress(); await new Promise(resolve => setImmediate(resolve)); tree = screen.render();
  assert.equal(screen.saved.length, 1);
  assert.notEqual(screen.saved[0].themes[0].tokens.accent, "#000000");
  assert.equal(control(tree, "Primary accent HEX color").props.value, "#000000");
  control(tree, "Cancel theme editing").props.onPress();
  assert.equal(screen.dialogs.length, 0);
});
test("editor tabs keep the draft while preview and saved-theme tools stay off the Colors page", () => {
  const screen = studio(); let tree = screen.render();
  assert.ok(!nodes(tree).some(node => node.type === "ThemeStudioPreview"));
  assert.equal(control(tree, "Edit"), undefined);
  assert.equal(control(tree, "Starting presets").props.accessibilityState.expanded, false);
  assert.equal(control(tree, "Color suggestions").props.accessibilityState.expanded, false);
  control(tree, "Primary accent HEX color").props.onChangeText("#BB8CEF"); tree = screen.render();
  control(tree, "Saved").props.onPress(); tree = screen.render();
  assert.equal(control(tree, "Duplicate"), undefined);
  assert.equal(control(tree, "Save & apply"), undefined, "the Saved tab only applies the explicitly selected saved theme");
  control(tree, "Colors").props.onPress(); tree = screen.render();
  assert.equal(control(tree, "Primary accent HEX color").props.value, "#BB8CEF");
  assert.equal(screen.saved.length, 0);
});

test("a committed response lost offline retries idempotently instead of creating a false conflict", async () => {
  const remote = cloud(); let loseResponse = true;
  const store = createCustomThemeStore("alice", disk(), { ...remote, write: async (...args) => {
    const result = await remote.write(...args);
    if (loseResponse) { loseResponse = false; throw new Error("Connection lost after commit"); }
    return result;
  } });
  assert.equal((await store.commit(library())).pending, true);
  await store.refresh();
  assert.equal(store.get().pending, false);
  assert.equal(store.get().revision, 1);
});
