import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import ts from "typescript";
import { loadModule } from "./helpers/chart-mocks.mjs";

function load(file, modules = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { exports, require: name => modules[name], AbortController, setTimeout, clearTimeout, Promise, Error, JSON, Number });
  return exports;
}
const colors = loadModule("src/design/custom-theme.ts", { "./palettes": loadModule("src/design/palettes.ts") });
const { themeRequest } = load("src/data/theme-request.ts");
const { createCustomThemeStore } = load("src/data/custom-theme-store.ts", {
  "../design/custom-theme": colors, "./theme-request": { themeRequest: action => themeRequest(action, 15) },
});
// A selection that differs from EMPTY_LIBRARY, so the tests can tell whose data won.
const library = () => ({ version: 2, themes: [{ version: 2, id: "00000000-0000-4000-8000-000000000001", name: "Mine", dark: true, tokens: colors.generateTokens("#3366FF", true) }], selection: { kind: "custom", id: "00000000-0000-4000-8000-000000000001" } });
const disk = () => { const values = new Map(); return { getItem: async key => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); } }; };

test("theme deadlines release a caller even when the transport ignores abort", async () => {
  let signal;
  await assert.rejects(themeRequest(value => { signal = value; return new Promise(() => {}); }, 10), /timed out/);
  assert.equal(signal.aborted, true);
  assert.equal(await themeRequest(async () => "retried", 10), "retried");
});

test("a timed-out read releases the outbox queue and a late response cannot replace newer data", async () => {
  let finish;
  const remote = {
    read: () => new Promise(resolve => { finish = resolve; }),
    write: async value => ({ library: value, revision: 1 }),
  };
  const store = createCustomThemeStore("alice", disk(), remote);
  await assert.rejects(store.refresh(), /timed out/);
  await store.commit(library());
  finish({ library: colors.EMPTY_LIBRARY, revision: 99 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.get().library.selection.id, "00000000-0000-4000-8000-000000000001");
  assert.equal(store.get().revision, 1);
});

test("a stalled write stays durable and retries after the timeout rather than blocking every later operation", async () => {
  let stalled = true;
  const local = disk();
  const remote = { read: async () => ({ library: colors.EMPTY_LIBRARY, revision: 0 }), write: async value => {
    if (stalled) return new Promise(() => {});
    return { library: value, revision: 1 };
  } };
  const store = createCustomThemeStore("alice", local, remote);
  const result = await store.commit(library());
  assert.equal(result.pending, true);
  assert.match(result.error.message, /timed out/);
  const restarted = createCustomThemeStore("alice", local, remote); await restarted.load();
  assert.equal(restarted.get().pending, true);
  stalled = false; await store.refresh();
  assert.equal(store.get().pending, false);
  assert.equal(store.get().library.selection.id, "00000000-0000-4000-8000-000000000001");
});
