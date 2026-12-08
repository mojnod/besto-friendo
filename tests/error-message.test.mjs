import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/error-message.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const sandbox = { exports: {}, Error };
vm.runInNewContext(source, sandbox);
const { messageOf } = sandbox.exports;

test("an Error gives its message", () => {
  assert.equal(messageOf(new Error("Network request failed"), "fallback"), "Network request failed");
});

test("a plain-object error with a message gives that message", () => {
  assert.equal(messageOf({ code: "42501", message: "Profile pictures are set by uploading an image", details: null }, "fallback"),
    "Profile pictures are set by uploading an image");
});

test("anything without a usable message gives the fallback", () => {
  for (const cause of [null, undefined, "boom", 42, {}, { message: "" }, { message: "   " }, { message: 7 }, new Error("")]) {
    assert.equal(messageOf(cause, "fallback"), "fallback");
  }
});
