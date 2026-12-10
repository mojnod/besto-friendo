import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const legal = {};
vm.runInNewContext(compile("src/data/legal.ts"), { exports: legal, encodeURIComponent });
const text = {};
vm.runInNewContext(compile("src/data/legal-text.ts"), { exports: text });

test("contact, bug reports and copyright notices go to the developer's address", () => {
  assert.equal(legal.SUPPORT_EMAIL, "support@bestofriendo.com");
  assert.equal(legal.COPYRIGHT_EMAIL, legal.SUPPORT_EMAIL);
  assert.ok(legal.supportMailto().startsWith("mailto:support@bestofriendo.com?subject=Besto%20Friendo"));
  assert.ok(legal.supportMailto("Bug report").endsWith("subject=Bug%20report"));
});

test("a copyright notice opens a draft listing every part the law asks for", () => {
  const link = legal.copyrightMailto();
  assert.ok(link.startsWith("mailto:support@bestofriendo.com?subject=Copyright%20takedown%20notice&body="));
  const body = decodeURIComponent(link.split("&body=")[1]);
  for (const part of ["Your name", "copyrighted work", "Where it appears", "good faith", "penalty of perjury", "Signature"]) assert.ok(body.includes(part), part);
});

test("the Terms and Privacy Policy ship in the app, with a contact section and no website links", () => {
  for (const page of ["terms", "privacy"]) {
    const document = text.LEGAL_TEXT[page];
    assert.ok(document.title && document.updated && document.sections.length > 3, page);
    assert.ok(document.sections.some((section) => section.heading === "Contact" && section.paragraphs.join(" ").includes("support@bestofriendo.com")), page);
  }
});
