import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const exports = {};
const source = ts.transpileModule(fs.readFileSync("src/data/catalog-search.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(source, { exports, Map });
const row = (id, members, title = `Title ${id}`) => ({ id, members, community: 8, title, subtitle: "Kyoto", genres: ["Drama"] });
test("search normalization and popularity are computed once without changing catalog order", () => {
  const rows = [row(1, 2, "Upcoming Adventure"), row(2, 10)];
  const index = exports.indexSearchCatalog(rows);
  assert.deepEqual(Array.from(index.popular, (item) => item.id), [2, 1]);
  assert.deepEqual(rows.map((item) => item.id), [1, 2]);
  assert.equal(exports.matchesCatalogTerm(index, rows[0], "adventure"), true);
  assert.equal(exports.matchesCatalogTerm(index, rows[0], "kyoto drama"), true);
  assert.equal(exports.matchesCatalogTerm(index, rows[0], "absent"), false);
});
test("offline states distinguish partial launch data from saved full results", () => {
  assert.match(exports.catalogFailureMessage(false), /partial.*missing/);
  assert.match(exports.catalogFailureMessage(true), /saved catalog.*out of date/);
});
