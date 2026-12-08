import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

import { fakeClock } from "./helpers/fake-clock.mjs";

function load() {
  const clock = fakeClock(), listeners = [];
  const appState = { currentState: "active", addEventListener: (_event, listener) => { listeners.push(listener); return { remove: () => listeners.splice(listeners.indexOf(listener), 1) }; } };
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync("src/data/launch-update.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, {
    exports, __DEV__: false, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, Promise, Date,
    require: (name) => name === "react-native" ? { AppState: appState } : {},
  });
  return { ...exports, clock, appState, emit: (state) => { appState.currentState = state; listeners.forEach((listener) => listener(state)); }, listeners };
}

function fakeUpdates(clock, { available = true, isNew = true, enabled = true, emergency = false, checkMs = 0, fetchMs = 0, fail = false, stallReload = false } = {}) {
  const calls = [];
  return {
    calls, isEnabled: enabled, isEmergencyLaunch: emergency,
    checkForUpdateAsync: async () => { calls.push("check"); await clock.sleep(checkMs); if (fail) throw new Error("offline"); return { isAvailable: available }; },
    fetchUpdateAsync: async () => { calls.push("fetch"); await clock.sleep(fetchMs); return { isNew }; },
    reloadAsync: async (options) => { calls.push(["reload", options.reloadScreenOptions.backgroundColor]); if (stallReload) await new Promise(() => {}); },
  };
}
function settled(promise) { let done = false; void promise.then(() => { done = true; }); return () => done; }

test("a new update found at launch reloads while retaining the update screen", async () => {
  const m = load(), updates = fakeUpdates(m.clock);
  let downloading = 0;
  const done = settled(m.applyUpdateOnLaunch(updates, { onDownloading: () => downloading++ }));
  await m.clock.advance(0);
  assert.deepEqual(updates.calls, ["check", "fetch", ["reload", "#101112"]]);
  assert.equal(downloading, 1);
  assert.equal(done(), false);
  await m.clock.advance(3000);
  assert.equal(done(), true, "native reload fallback eventually releases the screen");
});

test("nothing new, offline, disabled or emergency: launch continues without reload", async () => {
  for (const options of [{ available: false }, { isNew: false }, { fail: true }, { enabled: false }, { emergency: true }]) {
    const m = load(), updates = fakeUpdates(m.clock, options);
    let downloading = false;
    const done = settled(m.applyUpdateOnLaunch(updates, { onDownloading: () => { downloading = true; } }));
    await m.clock.advance(0);
    assert.equal(done(), true, JSON.stringify(options));
    assert.equal(downloading, options.isNew === false);
    assert.ok(!updates.calls.some(Array.isArray));
  }
});

test("a slow check releases launch; a timely check grants the download its own budget", async () => {
  const m = load(), updates = fakeUpdates(m.clock, { checkMs: 80 });
  const done = settled(m.applyUpdateOnLaunch(updates, { checkMs: 20 }));
  await m.clock.advance(20); assert.equal(done(), true);
  await m.clock.advance(80); assert.deepEqual(updates.calls, ["check"]);
  const next = load(), downloading = fakeUpdates(next.clock, { fetchMs: 60 });
  const nextDone = settled(next.applyUpdateOnLaunch(downloading, { checkMs: 20, downloadMs: 1000 }));
  await next.clock.advance(60);
  assert.equal(nextDone(), false);
  assert.deepEqual(downloading.calls, ["check", "fetch", ["reload", "#101112"]]);
});

test("an over-budget download never reloads mid-use", async () => {
  const m = load(), updates = fakeUpdates(m.clock, { fetchMs: 80 });
  const done = settled(m.applyUpdateOnLaunch(updates, { downloadMs: 20 }));
  await m.clock.advance(20); assert.equal(done(), true);
  await m.clock.advance(80); assert.deepEqual(updates.calls, ["check", "fetch"]);
});

test("a hanging native reload cannot leave the update screen indefinitely", async () => {
  const m = load(), updates = fakeUpdates(m.clock, { stallReload: true });
  const done = settled(m.applyUpdateOnLaunch(updates));
  await m.clock.advance(2999); assert.equal(done(), false);
  await m.clock.advance(1); assert.equal(done(), true);
});

test("return checks only after a long absence and stops after unsubscribe", async () => {
  const m = load(), updates = fakeUpdates(m.clock);
  const stop = m.applyUpdateOnReturn(updates, 1000, false, m.clock.now);
  m.emit("background"); await m.clock.advance(500); m.emit("active"); await m.clock.advance(0);
  assert.deepEqual(updates.calls, []);
  m.emit("background"); await m.clock.advance(1500); m.emit("active"); await m.clock.advance(0);
  assert.deepEqual(updates.calls, ["check", "fetch", ["reload", "#101112"]]);
  stop(); assert.equal(m.listeners.length, 0);
});

test("an abandoned return check cannot reload after leaving or unsubscribing", async () => {
  for (const unsubscribe of [false, true]) {
    const m = load(), updates = fakeUpdates(m.clock, { fetchMs: 100 });
    const stop = m.applyUpdateOnReturn(updates, 10, false, m.clock.now);
    m.emit("background"); await m.clock.advance(20); m.emit("active"); await m.clock.advance(0);
    if (unsubscribe) stop(); else { m.emit("background"); m.emit("active"); }
    await m.clock.advance(100);
    assert.deepEqual(updates.calls, ["check", "fetch"]);
  }
});

test("backgrounding during launch download avoids a reload", async () => {
  const m = load(), updates = fakeUpdates(m.clock, { fetchMs: 100 });
  const done = settled(m.applyUpdateOnLaunch(updates));
  await m.clock.advance(0); m.emit("background"); await m.clock.advance(100);
  assert.equal(done(), true); assert.deepEqual(updates.calls, ["check", "fetch"]);
});

test("return downloads deduplicate and time out even when the native check stalls", async () => {
  const m = load(), updates = fakeUpdates(m.clock);
  updates.checkForUpdateAsync = () => { updates.calls.push("check"); return new Promise(() => {}); };
  const first = m.downloadUpdate(updates), second = m.downloadUpdate(updates);
  assert.strictEqual(first, second);
  await m.clock.advance(m.CHECK_BUDGET_MS + m.DOWNLOAD_BUDGET_MS);
  assert.equal(await first, false);
  assert.equal(m.clock.timers.size, 0);
  void m.downloadUpdate(updates);
  assert.deepEqual(updates.calls, ["check", "check"], "a timeout must not poison later checks");
});

test("an expired return check does not start a late download", async () => {
  const m = load(), updates = fakeUpdates(m.clock, { checkMs: 20_000 });
  const result = m.downloadUpdate(updates);
  await m.clock.advance(18_000); assert.equal(await result, false);
  await m.clock.advance(2000); assert.deepEqual(updates.calls, ["check"]);
});

test("development builds never check", async () => {
  const m = load(), updates = fakeUpdates(m.clock);
  assert.equal(await m.applyUpdateOnLaunch(updates, { dev: true }), undefined);
  m.applyUpdateOnReturn(updates, 0, true);
  assert.equal(m.listeners.length, 0); assert.deepEqual(updates.calls, []);
});
