import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const load = () => {
  const source = ts.transpileModule(fs.readFileSync("src/data/profile-preview.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Map });
  return exports;
};

test("the member tapped in a list is remembered for their profile's loading screen", () => {
  const { rememberProfilePreview, getProfilePreview } = load();
  rememberProfilePreview("u1", { username: "kai", avatarUrl: "k.jpg" });
  assert.deepEqual({ ...getProfilePreview("u1") }, { username: "kai", avatarUrl: "k.jpg" });
  assert.equal(getProfilePreview("u2"), null);
});

test("nothing is remembered without an id or a name", () => {
  const { rememberProfilePreview, getProfilePreview } = load();
  rememberProfilePreview(null, { username: "kai", avatarUrl: null });
  rememberProfilePreview("u3", { username: "", avatarUrl: null });
  assert.equal(getProfilePreview("u3"), null);
});

test("only the most recent few hundred are kept", () => {
  const { rememberProfilePreview, getProfilePreview } = load();
  for (let index = 0; index < 250; index += 1) rememberProfilePreview(`u${index}`, { username: `n${index}`, avatarUrl: null });
  assert.equal(getProfilePreview("u0"), null);
  assert.equal(getProfilePreview("u249").username, "n249");
});
