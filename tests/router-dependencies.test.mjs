import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

test("Expo Router can still parse callback parameters and repeated filters with the patched decoder", () => {
  const require = createRequire(import.meta.url);
  const routerRequire = createRequire(require.resolve("expo-router/package.json"));
  const query = routerRequire("query-string");
  const params = { redirect: "besto://auth/callback", state: "a+b = c", tag: ["日本語", "ação"] };
  assert.deepEqual({ ...query.parse(query.stringify(params)) }, params);
  assert.equal(query.parse("name=Hello+World").name, "Hello World");
});
