import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// A stand-in for expo-file-system (files and folders in maps) and a timer the tests fire by hand.
function load(options = {}) {
  const files = new Map(options.files ?? []);
  const folders = new Set(options.folders ?? []);
  const log = { writes: [], folderDeletes: 0 };
  class Directory {
    constructor(parent, name) { this.path = `${parent.path}/${name}`; this.uri = this.path; }
    get exists() { return folders.has(this.path); }
    create() { folders.add(this.path); }
    delete() { if (options.failDelete) throw new Error("busy"); log.folderDeletes++; folders.delete(this.path); for (const key of [...files.keys()]) if (key.startsWith(`${this.path}/`)) files.delete(key); }
  }
  class File {
    constructor(directory, name) { this.path = `${directory.path}/${name}`; this.uri = this.path; }
    get exists() { return files.has(this.path); }
    create() { files.set(this.path, ""); }
    write() { throw new Error("Synchronous writes are forbidden"); }
    async text() { if (options.failRead) throw new Error("unreadable"); return files.get(this.path); }
  }
  const timers = [];
  const setTimeoutStub = (callback, ms) => { const timer = { callback, ms, cleared: false }; timers.push(timer); return timer; };
  const clearTimeoutStub = (timer) => { timer.cleared = true; };
  const source = ts.transpileModule(fs.readFileSync("src/data/library-file.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, JSON, Array, Map, Promise, setTimeout: setTimeoutStub, clearTimeout: clearTimeoutStub, require: (name) => name === "expo-file-system/legacy" ? {
    makeDirectoryAsync: async (uri) => { await options.beforeDirectory?.(); folders.add(uri); },
    writeAsStringAsync: async (uri, text) => { await options.beforeWrite?.(uri, text); if (options.failWrite) throw new Error("no space"); log.writes.push(uri); files.set(uri, text); },
    deleteAsync: async (uri) => { if (options.failDelete) throw new Error("busy"); if (folders.has(uri)) { log.folderDeletes++; folders.delete(uri); } for (const key of [...files.keys()]) if (key.startsWith(`${uri}/`)) files.delete(key); },
  } : name === "./cache-json" ? { encodeCacheRows: async (rows, v, current, meta) => { await options.beforeEncode?.(); return current() ? JSON.stringify({ v, count: rows.length, rows, meta }) : null; } } : ({ File, Directory, Paths: { cache: { path: "cache" } } }) });
  const fire = async () => { for (const timer of timers.splice(0)) if (!timer.cleared) timer.callback(); await exports.readLibraryFile("__probe__"); };
  return { ...exports, files, folders, log, timers, fire };
}
const rows = (count) => Array.from({ length: count }, (_, index) => ({ id: index + 1 }));
const plain = (value) => JSON.parse(JSON.stringify(value));
const FILE = "cache/besto-library/user-1.json";

test("a saved library is written after a short wait and read back whole", async () => {
  const f = load();
  f.saveLibraryFile("user-1", rows(3));
  assert.equal(f.files.size, 0, "nothing is written until the wait is over");
  assert.equal(f.timers[0].ms, f.WRITE_DELAY_MS);
  await f.fire();
  assert.deepEqual(plain(await f.readLibraryFile("user-1")), rows(3));
});

test("the sync time survives restart and older library files remain readable without a sync time", async () => {
  const f = load();
  f.saveLibraryFile("user-1", rows(3), undefined, 12_345);
  await f.fire();
  const restarted = load({ files: f.files });
  assert.deepEqual(plain(await restarted.readLibrarySnapshot("user-1")), { rows: rows(3), syncedAt: 12_345 });
  const legacy = load({ files: [[FILE, f.encodeLibrary(rows(2))]] });
  assert.deepEqual(plain(await legacy.readLibrarySnapshot("user-1")), { rows: rows(2), syncedAt: 0 });
});

test("entry metadata survives restart alongside rows and sync time without breaking files without metas", async () => {
  const f = load();
  const metas = { 42: { listEntryId: 99, aniStatus: "CURRENT", repeat: 1, startedAt: "2025-01-05", completedAt: null, updatedAt: 500, note: "Great", customLists: ["Favorites"] } };
  f.saveLibraryFile("user-1", rows(2), undefined, 54_321, metas);
  await f.fire();
  const restarted = load({ files: f.files });
  assert.deepEqual(plain(await restarted.readLibrarySnapshot("user-1")), { rows: rows(2), syncedAt: 54_321, metas });
});

test("a run of saves is one write of the latest library", async () => {
  const f = load();
  f.saveLibraryFile("user-1", rows(1));
  f.saveLibraryFile("user-1", rows(2));
  f.saveLibraryFile("user-1", rows(5));
  assert.equal(f.timers.length, 1, "one timer, not one per save");
  await f.fire();
  assert.deepEqual(f.log.writes, [FILE]);
  assert.equal(JSON.parse(f.files.get(FILE)).rows.length, 5);
});

test("each member has their own file", async () => {
  const f = load();
  f.saveLibraryFile("user-1", rows(1));
  f.saveLibraryFile("user-2", rows(2));
  await f.fire();
  assert.deepEqual([...f.files.keys()].sort(), [FILE, "cache/besto-library/user-2.json"]);
});

test("a member id that is not a plain id cannot reach outside the folder", async () => {
  const f = load();
  f.saveLibraryFile("../../x/y", rows(1));
  await f.fire();
  assert.deepEqual([...f.files.keys()], ["cache/besto-library/______x_y.json"]);
});

test("the callback runs once the file is written, and not when the write fails", async () => {
  let saved = 0;
  const ok = load();
  ok.saveLibraryFile("user-1", rows(1), () => saved++);
  await ok.fire();
  assert.equal(saved, 1);
  const bad = load({ failWrite: true });
  bad.saveLibraryFile("user-1", rows(1), () => saved++);
  await bad.fire();
  assert.equal(saved, 1);
});

test("a failed write does not throw and the next save tries again", async () => {
  const f = load({ failWrite: true });
  f.saveLibraryFile("user-1", rows(1));
  await assert.doesNotReject(f.fire());
  f.saveLibraryFile("user-1", rows(1));
  assert.equal(f.timers.length, 1);
});

test("with no file, or one cut short or not JSON, the library reads as none", async () => {
  assert.equal(await load().readLibraryFile("user-1"), null);
  const whole = load();
  whole.saveLibraryFile("user-1", rows(30));
  await whole.fire();
  const text = whole.files.get(FILE);
  assert.equal(await load({ files: [[FILE, text.slice(0, text.length / 2)]] }).readLibraryFile("user-1"), null);
  assert.equal(await load({ files: [[FILE, "nope"]] }).readLibraryFile("user-1"), null);
});

test("a file of another layout, or whose count disagrees, reads as none", async () => {
  const f = load();
  assert.equal(f.decodeLibrary(JSON.stringify({ v: 2, count: 1, rows: rows(1) })), null);
  assert.equal(f.decodeLibrary(JSON.stringify({ v: 1, count: 3, rows: rows(1) })), null);
  assert.equal(f.decodeLibrary(JSON.stringify({ v: 1, count: 1, rows: "x" })), null);
  assert.equal(f.decodeLibrary("null"), null);
  assert.equal(plain(f.decodeLibrary(f.encodeLibrary([]))).length, 0, "an empty library is a library");
});

test("a read that fails reads as none and does not throw", async () => {
  assert.equal(await load({ files: [[FILE, "x"]], failRead: true }).readLibraryFile("user-1"), null);
});

test("signing out deletes the folder, and a write still waiting never happens", async () => {
  const f = load();
  f.saveLibraryFile("user-1", rows(2));
  await f.fire();
  f.saveLibraryFile("user-1", rows(9));
  await f.removeLibraryFiles();
  await f.fire();
  assert.equal(f.log.folderDeletes, 1);
  assert.equal(f.files.size, 0);
  assert.equal(await f.readLibraryFile("user-1"), null);
});

test("removing with nothing saved, or a folder that will not delete, does not throw", async () => {
  await assert.doesNotReject(load().removeLibraryFiles());
  await assert.doesNotReject(load({ folders: ["cache/besto-library"], failDelete: true }).removeLibraryFiles());
});

test("after a sign-out a new save writes again", async () => {
  const f = load();
  f.saveLibraryFile("user-1", rows(2));
  await f.removeLibraryFiles();
  f.saveLibraryFile("user-2", rows(3));
  await f.fire();
  assert.deepEqual(plain(await f.readLibraryFile("user-2")), rows(3));
  assert.equal(await f.readLibraryFile("user-1"), null);
});

test("sign-out during a native write suppresses its callback and deletes after the write finishes", async () => {
  let release, entered, callbacks = 0;
  const started = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const f = load({ beforeWrite: async () => { entered(); await gate; } });
  f.saveLibraryFile("user-1", rows(3), () => callbacks++);
  const flush = f.fire();
  await started;
  const removed = f.removeLibraryFiles();
  release();
  await flush; await removed;
  assert.equal(callbacks, 0);
  assert.equal(f.files.size, 0);
  assert.equal(f.folders.size, 0);
});

test("sign-out cancels serialization before it can create a member file", async () => {
  let release, entered;
  const started = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const f = load({ beforeEncode: async () => { entered(); await gate; } });
  f.saveLibraryFile("user-1", rows(300));
  const flush = f.fire(); await started;
  const removed = f.removeLibraryFiles(); release();
  await flush; await removed;
  assert.equal(f.log.writes.length, 0);
  assert.equal(f.files.size, 0);
});

test("a new account's save is committed after sign-out cleanup, never deleted by it", async () => {
  let release, entered;
  const started = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  let first = true;
  const f = load({ beforeWrite: async () => { if (first) { first = false; entered(); await gate; } } });
  f.saveLibraryFile("user-1", rows(3));
  const old = f.fire(); await started;
  const removed = f.removeLibraryFiles();
  f.saveLibraryFile("user-2", rows(5));
  const next = f.fire(); release();
  await Promise.all([old, removed, next]);
  assert.equal(await f.readLibraryFile("user-1"), null);
  assert.equal((await f.readLibraryFile("user-2")).length, 5);
});

test("sign-out during directory creation stops the file write and removes the directory", async () => {
  let release, entered;
  const started = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const f = load({ beforeDirectory: async () => { entered(); await gate; } });
  f.saveLibraryFile("user-1", rows(3));
  const flush = f.fire(); await started;
  const removed = f.removeLibraryFiles(); release();
  await flush; await removed;
  assert.equal(f.log.writes.length, 0);
  assert.equal(f.folders.size, 0);
});
