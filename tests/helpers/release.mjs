import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

/** The real phase helper (anime-phase.ts), for tests that load a module which imports it. */
export function loadAnimePhase() {
  const source = ts.transpileModule(fs.readFileSync("src/data/anime-phase.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Date, Number });
  return exports;
}

/** The real release helper, for tests that load a module which imports it. `db` is its database, none by default. */
export function loadRelease(db = null) {
  const source = ts.transpileModule(fs.readFileSync("src/data/release.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Date, require: (name) => name === "./anime-phase" ? loadAnimePhase() : { db } });
  return exports;
}

/** The real cover helper, for tests that load a module which imports it. */
export function loadCovers() {
  const source = ts.transpileModule(fs.readFileSync("src/data/covers.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports });
  return exports;
}
