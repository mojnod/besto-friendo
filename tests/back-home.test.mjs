import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, requires = {}) {
  const source = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, require: (name) => { if (!(name in requires)) throw new Error(`unexpected import ${name}`); return requires[name]; } });
  return exports;
}

// Where going back from the notifications and messages screens lands.
const back = load("src/design/back-home.ts", {
  react: { useCallback: (fn) => fn },
  "react-native": { BackHandler: { addEventListener: () => ({ remove() {} }) } },
  "expo-router": { router: {}, useFocusEffect() {}, useNavigation: () => ({}) },
});
const stack = (...routes) => ({ index: routes.length - 1, routes });
const tabsOn = (current) => ({ name: "(tabs)", state: { index: ["index", "community", "lookup"].indexOf(current), routes: [{ name: "index" }, { name: "community" }, { name: "lookup" }] } });

test("back from a screen opened over Home, or over tabs that never stored a state, goes straight to Home", () => {
  assert.equal(back.homeIsBelow(stack(tabsOn("index"), { name: "notifications" })), true);
  assert.equal(back.homeIsBelow(stack({ name: "(tabs)" }, { name: "notifications" })), true);
});

test("back from a screen opened over another tab is redirected to Home", () => {
  assert.equal(back.homeIsBelow(stack(tabsOn("community"), { name: "notifications" })), false);
});

test("back from a screen opened over another screen, or one opened alone, is redirected to Home", () => {
  assert.equal(back.homeIsBelow(stack(tabsOn("index"), { name: "anime/[id]" }, { name: "notifications" })), false);
  assert.equal(back.homeIsBelow(stack({ name: "notifications" })), false);
  assert.equal(back.homeIsBelow(undefined), false);
});
