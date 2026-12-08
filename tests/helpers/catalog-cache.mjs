import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

/** An in-memory stand-in for the catalog files in the app's cache folder. Rows round-trip as JSON. */
export function memoryCatalogFile(initial = null) {
  const state = { saved: initial, writes: 0, metaWrites: 0, oldFileRemoved: 0, fail: false };
  return {
    state,
    readCatalogFile: async () => (state.saved ? JSON.parse(JSON.stringify(state.saved)) : null),
    writeCatalogFile: async (rows, at, etag = null) => {
      if (state.fail) return false;
      state.writes++;
      state.saved = { rows: JSON.parse(JSON.stringify(rows)), at, etag };
      return true;
    },
    writeCatalogMeta: async (at, etag, count) => {
      if (state.fail || !state.saved || state.saved.rows.length !== count) return false;
      state.metaWrites++;
      state.saved = { ...state.saved, at, etag };
      return true;
    },
    removeOldCatalogFile: () => { state.oldFileRemoved++; },
  };
}

/** The real shared catalog, reading and writing through `deviceCache` (the old AsyncStorage copy) and `files`. Each call is a new copy, with its own memory. */
export function loadCatalogCache(deviceCache, files = memoryCatalogFile()) {
  const source = ts.transpileModule(fs.readFileSync("src/data/catalog-cache.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Date, Number, Array, Object, Math, Promise, Error, JSON, Boolean, require: (name) => name === "./catalog-file" ? files : deviceCache });
  return exports;
}
