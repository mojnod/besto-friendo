import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const intent = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/app/+native-intent.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: intent, decodeURIComponent });
const redirect = (path) => intent.redirectSystemPath({ path, initial: true });

test("app links pass through, and web addresses go Home because the app claims no website", () => {
  assert.equal(redirect("/anime/5"), "/anime/5");
  assert.equal(redirect("besto://auth/callback?code=x"), "besto://auth/callback?code=x", "sign-in redirects are untouched");
  assert.equal(redirect("https://example.com/anime/1"), "/");
});

test("system links reject oversized or invalid queries before routing and preserve valid encoding", () => {
  assert.equal(redirect("besto://search?q=100%"), "/");
  assert.equal(redirect(`besto://search?q=${"a".repeat(8192)}`), "/");
  assert.equal(redirect("besto://search?q=%E5%90%9B%20%26%20you"), "besto://search?q=%E5%90%9B%20%26%20you");
  assert.equal(redirect("besto://auth/callback?code=a%2Bb#state=valid"), "besto://auth/callback?code=a%2Bb#state=valid");
});
