import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// A stand-in for expo-file-system: files in a map, keyed by the path they were made with.
function load(options = {}) {
  const files = new Map(options.files ?? []);
  const log = { created: [], writes: [], deleted: [] };
  class File {
    constructor(directory, name) { this.path = `${directory.path}/${name}`; this.uri = this.path; }
    get exists() { return files.has(this.path); }
    create() { if (options.failCreate) throw new Error("no space"); log.created.push(this.path); files.set(this.path, ""); }
    write() { throw new Error("Synchronous writes are forbidden"); }
    delete() { log.deleted.push(this.path); files.delete(this.path); }
    async text() { if (options.failRead) throw new Error("unreadable"); return files.get(this.path); }
  }
  const Paths = { cache: { path: "cache" } };
  const source = ts.transpileModule(fs.readFileSync("src/data/catalog-file.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, JSON, Array, Number, Promise, require: (name) => name === "expo-file-system/legacy" ? {
    writeAsStringAsync: async (uri, text) => { await options.beforeWrite?.(uri, text); if (options.failWrite || options.failCreate) throw new Error("no space"); if (!files.has(uri)) log.created.push(uri); log.writes.push(uri); files.set(uri, text); },
    deleteAsync: async (uri) => { if (files.has(uri)) { log.deleted.push(uri); files.delete(uri); } },
  } : name === "./cache-json" ? { encodeCacheRows: async (rows, v) => JSON.stringify({ v, count: rows.length, rows }) } : ({ File, Paths }) });
  return { ...exports, files, log };
}
const rows = (count) => Array.from({ length: count }, (_, index) => ({ mal_id: index + 1, title: `Title ${index + 1}` }));
const plain = (value) => JSON.parse(JSON.stringify(value));
const ROWS = "cache/besto-catalog-v1.json";
const META = "cache/besto-catalog-v1.meta.json";

test("a catalog is written and read back whole, with the time and ETag it was saved with", async () => {
  const f = load();
  assert.equal(await f.writeCatalogFile(rows(3), 1234, '"abc"'), true);
  const saved = await f.readCatalogFile();
  assert.deepEqual(plain(saved.rows).map((row) => row.mal_id), [1, 2, 3]);
  assert.equal(saved.at, 1234);
  assert.equal(saved.etag, '"abc"');
});

test("a catalog saved with no ETag reads back with none", async () => {
  const f = load();
  await f.writeCatalogFile(rows(2), 5);
  assert.equal((await f.readCatalogFile()).etag, null);
});

test("it is two files in the cache folder", async () => {
  const f = load();
  await f.writeCatalogFile(rows(1), 1);
  assert.deepEqual([...f.files.keys()].sort(), [ROWS, META].sort());
});

test("the rows are written before the meta, so a read never sees a meta for rows that are not there", async () => {
  const f = load();
  await f.writeCatalogFile(rows(1), 1);
  assert.deepEqual(f.log.writes, [ROWS, META]);
});

test("a second save replaces the first in the same files", async () => {
  const f = load();
  await f.writeCatalogFile(rows(2), 1);
  await f.writeCatalogFile(rows(5), 2);
  assert.equal(f.files.size, 2);
  assert.equal((await f.readCatalogFile()).rows.length, 5);
  assert.equal(f.log.created.length, 2, "each file is made once");
});

test("renewing the age rewrites only the meta, and the rows stay as they were", async () => {
  const f = load();
  await f.writeCatalogFile(rows(4), 10, '"one"');
  const rowsText = f.files.get(ROWS);
  f.log.writes.length = 0;
  assert.equal(await f.writeCatalogMeta(99, '"one"', 4), true);
  assert.deepEqual(f.log.writes, [META]);
  assert.equal(f.files.get(ROWS), rowsText);
  const saved = await f.readCatalogFile();
  assert.equal(saved.at, 99);
  assert.equal(saved.rows.length, 4);
});

test("no files, or only one of the two, reads as no catalog", async () => {
  assert.equal(await load().readCatalogFile(), null);
  const f = load();
  await f.writeCatalogFile(rows(2), 1);
  f.files.delete(META);
  assert.equal(await f.readCatalogFile(), null);
});

test("rows cut short, or not JSON, are ignored, not shown half", async () => {
  const whole = load();
  await whole.writeCatalogFile(rows(50), 7);
  const text = whole.files.get(ROWS);
  const cut = load({ files: [[ROWS, text.slice(0, Math.floor(text.length / 2))], [META, whole.files.get(META)]] });
  assert.equal(await cut.readCatalogFile(), null);
  const junk = load({ files: [[ROWS, "not json"], [META, whole.files.get(META)]] });
  assert.equal(await junk.readCatalogFile(), null);
  const badMeta = load({ files: [[ROWS, text], [META, "not json"]] });
  assert.equal(await badMeta.readCatalogFile(), null);
});

test("rows and meta that disagree on the row count are ignored", () => {
  const f = load();
  const rowsText = f.encodeRows(rows(3));
  assert.equal(f.decodeCatalog(rowsText, f.encodeMeta(5, null, 9)), null);
  assert.equal(f.decodeCatalog(JSON.stringify({ v: 3, count: 9, rows: rows(3) }), f.encodeMeta(5, null, 3)), null);
});

test("files of another layout, or with no time or rows, are ignored", () => {
  const f = load();
  const meta = f.encodeMeta(5, null, 1);
  assert.equal(f.decodeCatalog(JSON.stringify({ v: 2, count: 1, rows: rows(1) }), meta), null);
  assert.equal(f.decodeCatalog(f.encodeRows(rows(1)), JSON.stringify({ v: 2, at: 5, count: 1 })), null);
  assert.equal(f.decodeCatalog(f.encodeRows(rows(1)), JSON.stringify({ v: 3, count: 1 })), null);
  assert.equal(f.decodeCatalog(JSON.stringify({ v: 3, count: 1, rows: "x" }), meta), null);
  assert.equal(f.decodeCatalog("null", meta), null);
});

test("an ETag that is not text reads as none", () => {
  const f = load();
  const decoded = f.decodeCatalog(f.encodeRows(rows(1)), JSON.stringify({ v: 3, at: 5, etag: 42, count: 1 }));
  assert.equal(decoded.etag, null);
});

test("encoding and decoding agree, including an empty catalog", () => {
  const f = load();
  assert.equal(f.decodeCatalog(f.encodeRows(rows(4)), f.encodeMeta(9, '"e"', 4)).rows.length, 4);
  assert.equal(f.decodeCatalog(f.encodeRows([]), f.encodeMeta(9, null, 0)).rows.length, 0);
});

test("a write that fails reports false and does not throw", async () => {
  assert.equal(await load({ failWrite: true }).writeCatalogFile(rows(1), 1), false);
  assert.equal(await load({ failCreate: true }).writeCatalogFile(rows(1), 1), false);
  assert.equal(await load({ failWrite: true }).writeCatalogMeta(1, null, 1), false);
});

test("a read that fails reads as no catalog and does not throw", async () => {
  const f = load({ files: [[ROWS, "x"], [META, "y"]], failRead: true });
  assert.equal(await f.readCatalogFile(), null);
});

test("the single file the old layout used is removed, and removing it when there is none does nothing", async () => {
  const f = load({ files: [["cache/catalog-v2.json", "old"]] });
  await f.removeOldCatalogFile();
  assert.equal(f.files.size, 0);
  await assert.doesNotReject(f.removeOldCatalogFile());
});

test("overlapping catalog saves, reads and meta renewals stay in commit order", async () => {
  let release, entered;
  const started = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  let blocked = false;
  const f = load({ beforeWrite: async () => { if (!blocked) { blocked = true; entered(); await gate; } } });
  const first = f.writeCatalogFile(rows(3), 1, "one");
  await started;
  const read = f.readCatalogFile();
  const second = f.writeCatalogFile(rows(5), 2, "two");
  const renew = f.writeCatalogMeta(3, "two", 5);
  assert.equal(f.log.writes.length, 0);
  release();
  await first;
  assert.equal((await read).rows.length, 3, "read must not mix two commits");
  await second; await renew;
  const saved = await f.readCatalogFile();
  assert.equal(saved.rows.length, 5);
  assert.equal(saved.etag, "two");
  assert.equal(saved.at, 3);
});
