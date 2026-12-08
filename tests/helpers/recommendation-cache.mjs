import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

/** An in-memory stand-in for the on-device cache (AsyncStorage in the app). Values round-trip as JSON. */
export function memoryDeviceCache(initial = {}) {
  const store = new Map(Object.entries(initial).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    store,
    readDeviceCache: async (key) => (store.has(key) ? JSON.parse(store.get(key)) : null),
    writeDeviceCache: (key, value) => { store.set(key, JSON.stringify(value)); },
    removeDeviceCache: (key) => { store.delete(key); },
    stored: (key) => (store.has(key) ? JSON.parse(store.get(key)) : null),
  };
}

/** The real recommendation cache, reading and writing through `deviceCache`. */
export function loadRecommendationCache(deviceCache = memoryDeviceCache()) {
  const source = ts.transpileModule(fs.readFileSync("src/data/recommendation-cache.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Date, Number, Array, Object, require: () => deviceCache });
  return exports;
}
