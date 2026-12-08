import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const help = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/data/help.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: help });

test("help search matches every word anywhere in an answer, ignoring case; empty shows everything", () => {
  assert.equal(help.searchHelp("").length, help.HELP_ANSWERS.length);
  const forum = help.searchHelp("FORUM thread");
  assert.ok(forum.some((item) => item.question === "How do I read the forum?"));
  assert.ok(forum.every((item) => `${item.category} ${item.question} ${item.answer}`.toLowerCase().includes("forum")));
  assert.equal(help.searchHelp("zzzz nothing").length, 0);
});

test("every answer has a category, a question ending in a question mark, and no iPhone-only wording", () => {
  for (const item of help.HELP_ANSWERS) {
    assert.ok(item.category && item.answer, item.question);
    assert.ok(item.question.endsWith("?"), item.question);
    assert.doesNotMatch(item.answer, /Continue with Apple|iPhone settings|App Store/, item.question);
    // Features Besto Friendo does not have must not be described.
    assert.doesNotMatch(`${item.category} ${item.question} ${item.answer}`, /Persona|Versus|Membership/, item.question);
  }
});
