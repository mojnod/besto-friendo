import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function community() {
  const source = fs.readFileSync("src/data/anime-community.ts", "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, require: () => ({ db: null }), fetch: async () => ({ ok: true, json: async () => ({ data: [] }) }) });
  return exports;
}

test("popular reviews sort by likes then newest date", () => {
  const { sortAnimeReviews } = community();
  const reviews = [
    { id: "old", likeCount: 4, createdAt: "2024-01-01" },
    { id: "popular", likeCount: 8, createdAt: "2023-01-01" },
    { id: "new", likeCount: 4, createdAt: "2025-01-01" },
  ];
  assert.deepEqual(Array.from(sortAnimeReviews(reviews), (review) => review.id), ["popular", "new", "old"]);
});

