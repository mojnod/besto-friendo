import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

/** The real keyed cache module, reading and writing through `deviceCache`. Each call is a new copy with its own memory. */
export function loadKeyedCache(deviceCache) {
  const source = ts.transpileModule(fs.readFileSync("src/data/keyed-cache.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const react = { useSyncExternalStore: (_subscribe, read) => read() };
  vm.runInNewContext(source, { exports, Map, Set, Date, Array, Boolean, Error, Promise, Object, require: (name) => name === "react" ? react : deviceCache });
  return exports;
}
