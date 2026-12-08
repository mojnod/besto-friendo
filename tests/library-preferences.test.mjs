import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function preferences(storage) {
  const output = ts.transpileModule(fs.readFileSync("src/data/library-preferences.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const layout = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/data/library-layout.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: layout });
  vm.runInNewContext(output, { exports, require: (name) => name === "./library-layout" ? layout : storage });
  return exports;
}

test("library ratings are visible by default and the Settings preference persists", async () => {
  const values = new Map();
  const storage = {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
  };
  const { loadLibraryPreferences, saveLibraryPreferences } = preferences(storage);
  assert.deepEqual(JSON.parse(JSON.stringify(await loadLibraryPreferences())), { showRatings: true });
  await saveLibraryPreferences({ showRatings: false });
  assert.deepEqual(JSON.parse(JSON.stringify(await loadLibraryPreferences())), { showRatings: false });
});

test("poster density defaults to four, persists within bounds, and survives Settings writes", async () => {
  const values = new Map();
  const api = preferences({ getItem: async (key) => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); } });
  assert.equal(await api.loadLibraryColumns(), 4);
  for (const [input, expected] of [[4, 4], [99, 5], [-1, 2], [NaN, 4]]) {
    await api.saveLibraryColumns(input);
    assert.equal(await api.loadLibraryColumns(), expected);
  }
  await api.saveLibraryColumns(5);
  await api.saveLibraryPreferences({ showRatings: false });
  assert.equal(await api.loadLibraryColumns(), 5);
  await api.saveLibraryColumns(2);
  assert.equal((await api.loadLibraryPreferences()).showRatings, false);
});

test("corrupt or unavailable density storage safely restores the default", async () => {
  for (const value of ["garbage", '"5"', "null", "{}"]) {
    assert.equal(await preferences({ getItem: async () => value }).loadLibraryColumns(), 4);
  }
  const api = preferences({ getItem: async () => { throw new Error("unavailable"); }, setItem: async () => { throw new Error("unavailable"); } });
  assert.equal(await api.loadLibraryColumns(), 4);
  await api.saveLibraryColumns(4);
});
