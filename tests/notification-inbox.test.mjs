import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, requires) {
  const source = ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Map, Set, Error, Date, Math, Number, Array, require: (name) => { if (!(name in requires)) throw new Error(`unexpected import ${name}`); return requires[name]; } });
  return exports;
}

// The count behind the bell.
function badge() {
  return load("src/data/notification-badge.ts", { react: { useSyncExternalStore: (_subscribe, read) => read() } });
}

test("the bell's count is set, read and forgotten", () => {
  const b = badge();
  assert.equal(b.getUnreadNotificationCount(), 0);
  b.setUnreadNotificationCount(4);
  assert.equal(b.getUnreadNotificationCount(), 4);
  b.forgetUnreadNotificationCount();
  assert.equal(b.getUnreadNotificationCount(), 0);
});

test("the count is never negative or fractional", () => {
  const b = badge();
  b.setUnreadNotificationCount(-3);
  assert.equal(b.getUnreadNotificationCount(), 0);
  b.setUnreadNotificationCount(2.9);
  assert.equal(b.getUnreadNotificationCount(), 2);
});

test("a count just set is fresh for a minute, so Home does not ask again, and one never set is not", () => {
  const b = badge();
  assert.equal(b.unreadCountIsFresh(), false, "nothing counted yet");
  b.setUnreadNotificationCount(0);
  assert.equal(b.unreadCountIsFresh(), true);
  assert.equal(b.unreadCountIsFresh(Date.now() + 61_000), false);
  b.forgetUnreadNotificationCount();
  assert.equal(b.unreadCountIsFresh(), false, "signing out forgets it");
});
