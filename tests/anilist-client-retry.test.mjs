import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/anilist/client.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

/** client.ts with fake timers and a scripted fetch, as in anilist-client.test.mjs. */
function harness(respond = () => ({})) {
  const exports = {};
  const timers = new Map();
  const calls = [];
  let time = 0, timerId = 0;
  vm.runInNewContext(source, {
    exports, Headers, AbortController, Date: { now: () => time },
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, at: time + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(_url, { body, signal }) {
      const { query } = JSON.parse(body);
      const call = { query, at: time };
      calls.push(call);
      const { status = 200, headers = {}, data = { query }, errors, json } = await respond(call, calls);
      return { status, ok: status === 200, headers: new Headers(headers), json: json ? () => json(signal) : async () => ({ data, errors }) };
    },
  });
  exports.configureAniListAuth(() => "member", () => undefined);
  const flush = () => new Promise(setImmediate);
  const advance = async (until) => {
    await flush();
    for (;;) {
      const next = [...timers.entries()].sort(([, a], [, b]) => a.at - b.at)[0];
      if (!next || next[1].at > until) break;
      const [id, { at, fn }] = next;
      timers.delete(id);
      time = at;
      fn();
      await flush();
    }
    time = until;
    await flush();
  };
  return { ...exports, calls, advance };
}

const httpServerError = { status: 500, data: null };
const graphQLServerError = { status: 200, data: null, errors: [{ message: "Internal Server Error", status: 500 }] };

test("the read retry waits 1.5 seconds", () => {
  assert.equal(harness().SERVER_ERROR_RETRY_MS, 1500);
});

for (const [name, failure] of [["HTTP 500", httpServerError], ["a GraphQL error with status 500", graphQLServerError]]) {
  test(`a read answered with ${name} is retried once after SERVER_ERROR_RETRY_MS and succeeds`, async () => {
    const client = harness((_call, calls) => calls.length === 1 ? failure : { data: { feed: "ok" } });
    let settled = false;
    const read = client.gql("feed").finally(() => { settled = true; });
    await client.advance(client.SERVER_ERROR_RETRY_MS - 1);
    assert.equal(client.calls.length, 1, "no retry before the pause");
    assert.equal(settled, false);
    await client.advance(client.SERVER_ERROR_RETRY_MS + 1_000);
    assert.equal(client.calls.length, 2);
    assert.ok(client.calls[1].at - client.calls[0].at >= client.SERVER_ERROR_RETRY_MS);
    assert.deepEqual({ ...(await read) }, { feed: "ok" });
    await client.advance(60_000);
    assert.equal(client.calls.length, 2, "exactly one retry");
  });

  test(`a read answered with ${name} twice rejects after its one retry`, async () => {
    const client = harness(() => failure);
    const read = assert.rejects(client.gql("feed"), { status: 500 });
    await client.advance(client.SERVER_ERROR_RETRY_MS + 1_000);
    await read;
    assert.equal(client.calls.length, 2);
    await client.advance(60_000);
    assert.equal(client.calls.length, 2);
  });

  test(`a write answered with ${name} is not retried`, async () => {
    const client = harness(() => failure);
    const write = assert.rejects(client.mutate("save"), { status: 500 });
    await client.advance(client.SERVER_ERROR_RETRY_MS + 1_000);
    await write;
    await client.advance(60_000);
    assert.equal(client.calls.length, 1);
  });
}
