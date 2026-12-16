import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/anilist/client.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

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

test("startup bursts reserve a rolling minute of allowance before any rate headers arrive", async () => {
  const client = harness();
  const reads = Array.from({ length: 32 }, (_, i) => client.gql(`query ${i}`));
  await client.advance(59_999);
  assert.equal(client.calls.length, 30);
  assert.ok(client.calls[1].at > client.calls[0].at);
  await client.advance(60_250);
  await Promise.all(reads);
  assert.equal(client.calls.length, 32);
});

test("writes jump ahead of queued background reads and the last three slots are available for taps", async () => {
  const client = harness(({ query }) => query === "prime" ? { headers: { "X-RateLimit-Remaining": "3" } } : {});
  const controller = new AbortController();
  await client.gql("prime");
  const background = client.gql("background", {}, { priority: "background", signal: controller.signal });
  const cancelled = assert.rejects(background, { name: "AbortError" });
  const write = client.mutate("save");
  await client.advance(250);
  await write;
  assert.deepEqual(client.calls.map(({ query }) => query), ["prime", "save"]);
  controller.abort();
  await cancelled;
  await client.advance(60_000);
  assert.equal(client.calls.length, 2);
});

test("a foreground consumer promotes a shared background query and cancelling one consumer keeps the other", async () => {
  const client = harness();
  const controller = new AbortController();
  await client.gql("prime");
  const useless = client.gql("obsolete", {}, { priority: "background", signal: controller.signal });
  const obsolete = assert.rejects(useless, { name: "AbortError" });
  const weak = client.gql("shared", {}, { priority: "background", signal: controller.signal });
  const weakCancelled = assert.rejects(weak, { name: "AbortError" });
  const strong = client.gql("shared");
  controller.abort();
  await client.advance(250);
  assert.equal((await strong).query, "shared");
  await Promise.all([obsolete, weakCancelled]);
  assert.deepEqual(client.calls.map(({ query }) => query), ["prime", "shared"]);
});

test("429 holds every request for Retry-After and retries the rejected mutation once", async () => {
  const client = harness(({ query }, calls) => query === "save" && calls.length === 1
    ? { status: 429, headers: { "Retry-After": "2", "X-RateLimit-Remaining": "0" } } : {});
  const write = client.mutate("save");
  const read = client.gql("read");
  await client.advance(1_999);
  assert.deepEqual(client.calls.map(({ query }) => query), ["save"]);
  await client.advance(2_250);
  assert.deepEqual(client.calls, [{ query: "save", at: 0 }, { query: "save", at: 2_000 }, { query: "read", at: 2_250 }]);
  await Promise.all([write, read]);
});

test("a list write only invalidates relevant reads, and a validation error leaves cache entries available", async () => {
  const client = harness(({ query }) => query === "invalid" ? { status: 400, data: null, errors: [{ message: "Invalid" }] } : {});
  const catalog = () => client.gql("catalog", {}, { cacheTags: ["media-stats"] });
  const entry = () => client.gql("entry", {}, { cacheTags: ["library"] });
  const reads = [catalog(), entry()];
  await client.advance(250);
  await Promise.all(reads);
  const write = client.mutate("save", {}, { invalidate: ["library"] });
  await client.advance(500);
  await write;
  const after = [catalog(), entry()];
  await client.advance(750);
  await Promise.all(after);
  const invalid = assert.rejects(client.mutate("invalid", {}, { invalidate: ["library"] }), { status: 400 });
  await client.advance(1_000);
  await invalid;
  await entry();
  assert.deepEqual(client.calls.map(({ query }) => query), ["catalog", "entry", "save", "entry", "invalid"]);
});

test("the request timeout also covers reading AniList's response body", async () => {
  const client = harness(() => ({
    json: (signal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("Abort")), { once: true })),
  }));
  const read = assert.rejects(client.gql("slow body", {}, { timeoutMs: 100 }), { status: 408 });
  await client.advance(100);
  await read;
});

test("noteHeaders recovers when AniList's rate-limit window resets early with a higher remaining count", async () => {
  const client = harness(({ query }) => {
    if (query === "prime") return { headers: { "X-RateLimit-Remaining": "3" } };
    if (query === "save") return { headers: { "X-RateLimit-Remaining": "29" } };
    return {};
  });
  await client.gql("prime");
  const background = client.gql("background", {}, { priority: "background" });
  await client.advance(250);
  const write = client.mutate("save");
  await client.advance(500);
  await Promise.all([write, background]);
  assert.deepEqual(client.calls, [
    { query: "prime", at: 0 },
    { query: "save", at: 250 },
    { query: "background", at: 500 },
  ]);
});

test("concurrent in-flight requests do not trigger false resets and reserve remaining budget accurately", async () => {
  const pending = new Map();
  const client = harness(({ query }) => {
    if (query === "prime") return { headers: { "X-RateLimit-Remaining": "29" } };
    if (query === "req1" || query === "req2") {
      return {
        json: () => new Promise((resolve) => { pending.set(query, resolve); }),
      };
    }
    if (query === "low") return { headers: { "X-RateLimit-Remaining": "3" } };
    return {};
  });
  await client.gql("prime");
  // req1 and req2 are concurrent; without decrementing serverRemaining at dispatch, returning 28/27 does not extend serverResetAt.
  const r1 = client.gql("req1");
  await client.advance(250);
  const r2 = client.gql("req2");
  await client.advance(500);
  assert.deepEqual(client.calls.map(({ query }) => query), ["prime", "req1", "req2"]);
  pending.get("req1")({ data: { query: "req1" } });
  await client.advance(1_000);
  pending.get("req2")({ data: { query: "req2" } });
  await Promise.all([r1, r2]);
  await client.gql("low");
  const bg = client.gql("bg", {}, { priority: "background" });
  await client.advance(59_999);
  assert.ok(!client.calls.some((call) => call.query === "bg"));
  await client.advance(60_000);
  await bg;
  assert.equal(client.calls.at(-1).query, "bg");
  assert.equal(client.calls.at(-1).at, 60_000);
});

test("dispatch accounts for in-flight requests against reserve and caps background concurrency at MAX_ACTIVE - 1", async () => {
  const pending = new Map();
  const client = harness(({ query }) => {
    if (query === "prime5") return { headers: { "X-RateLimit-Remaining": "5" } };
    return { json: () => new Promise((resolve) => { pending.set(query, resolve); }) };
  });
  await client.gql("prime5");
  // Under half the budget left (5 of 30), background reads are spaced a minute / limit = 2 s apart.
  const bg1 = client.gql("bg1", {}, { priority: "background" });
  await client.advance(1_999);
  assert.deepEqual(client.calls.map(({ query }) => query), ["prime5"]);
  await client.advance(2_000);
  const bg2 = client.gql("bg2", {}, { priority: "background" });
  await client.advance(4_000);
  const bg3 = client.gql("bg3", {}, { priority: "background" });
  await client.advance(6_000);
  // serverRemaining=5 and 2 active => effectiveRemaining=3 <= reserve(3), so bg3 waits.
  assert.deepEqual(client.calls.map(({ query }) => query), ["prime5", "bg1", "bg2"]);
  // Taps keep the short gap.
  const fg = client.gql("fg");
  await client.advance(6_250);
  assert.deepEqual(client.calls.map(({ query }) => query), ["prime5", "bg1", "bg2", "fg"]);
  pending.get("bg1")({ data: { query: "bg1" } });
  pending.get("bg2")({ data: { query: "bg2" } });
  pending.get("fg")({ data: { query: "fg" } });
  await Promise.all([bg1, bg2, fg]);
  await client.advance(60_000);
  pending.get("bg3")({ data: { query: "bg3" } });
  await bg3;
  assert.equal(client.calls.at(-1).query, "bg3");
});

test("MAX_ACTIVE allows 3 concurrent background requests while leaving a 4th slot for foreground work", async () => {
  const pending = new Map();
  const client = harness(({ query }) => ({
    json: () => new Promise((resolve) => { pending.set(query, resolve); }),
  }));
  const bg1 = client.gql("bg1", {}, { priority: "background" });
  const bg2 = client.gql("bg2", {}, { priority: "background" });
  const bg3 = client.gql("bg3", {}, { priority: "background" });
  const bg4 = client.gql("bg4", {}, { priority: "background" });
  await client.advance(1_000);
  assert.deepEqual(client.calls.map(({ query }) => query), ["bg1", "bg2", "bg3"]);
  const fg = client.gql("fg");
  await client.advance(1_250);
  assert.deepEqual(client.calls.map(({ query }) => query), ["bg1", "bg2", "bg3", "fg"]);
  pending.get("fg")({ data: { query: "fg" } });
  await fg;
  pending.get("bg1")({ data: { query: "bg1" } });
  await bg1;
  await client.advance(1_500);
  assert.equal(client.calls.at(-1).query, "bg4");
  pending.get("bg2")({ data: { query: "bg2" } });
  pending.get("bg3")({ data: { query: "bg3" } });
  pending.get("bg4")({ data: { query: "bg4" } });
  await Promise.all([bg2, bg3, bg4]);
});
