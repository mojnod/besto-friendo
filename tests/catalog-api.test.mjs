import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// The real download function, with fetch stubbed so the tests see the request and choose the answer.
function loadDownload(fetchStub, dbRows = null, options = {}) {
  const source = ts.transpileModule(fs.readFileSync("src/data/catalog-api.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const db = { from: () => {
    let from = 0, to = 999, config;
    const builder = {
      select: (_columns, value) => { config = value; options.calls?.push(value); return builder; },
      not: () => builder, order: () => builder,
      range: (start, end) => { from = start; to = end; return builder; },
      abortSignal: (signal) => { options.signals?.push(signal); return builder; },
      then: (resolve, reject) => {
        options.onPage?.(from);
        return Promise.resolve({ data: dbRows?.slice(from, Math.min(to + 1, from + (options.pageSize ?? 1000))) ?? null, count: config?.count ? options.total ?? dbRows?.length ?? null : null, error: dbRows ? null : new Error("down") }).then(resolve, reject);
      },
    };
    return builder;
  } };
  const exports = {};
  vm.runInNewContext(source, {
    exports, AbortController, setTimeout: options.setTimeout ?? setTimeout, clearTimeout: options.clearTimeout ?? clearTimeout,
    require: (name) => name === "./auth" ? { db } : name === "./catalog-cache" ? { sharedCatalog: async (download) => download(null) } : name.endsWith("catalog-snapshot.json") ? [] : {},
    fetch: fetchStub,
    process: { env: { EXPO_PUBLIC_CATALOG_API_ORIGIN: "https://example.test" } },
  });
  return exports;
}
const json = (body, headers = {}) => ({ ok: true, status: 200, headers: { get: (name) => headers[name] ?? null }, json: async () => body });
const plain = (value) => JSON.parse(JSON.stringify(value));

test("an already cancelled score consumer starts no request", async () => {
  let calls = 0;
  const api = loadDownload(async () => { calls++; return json({}); });
  const controller = new AbortController(); controller.abort();
  assert.deepEqual(plain(await api.fetchPublicStats(controller.signal)), {});
  assert.equal(calls, 0);
});
