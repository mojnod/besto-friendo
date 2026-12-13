import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { jsxRuntime, textsOf, transpile } from "./helpers/chart-mocks.mjs";

function setup({ dev = false, emergency = false, fail = false } = {}) {
  const calls = [], state = [], exports = {};
  let index = 0;
  const native = { currentlyRunning: { channel: "production", updateId: "running-id", isEmergencyLaunch: emergency } };
  const modules = {
    "react/jsx-runtime": jsxRuntime,
    react: { useState(initial) {
      const slot = index++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], value => { state[slot] = value; }];
    } },
    "react-native": { Pressable: "Pressable", Text: "Text" },
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }) },
    "expo-updates": {
      isEnabled: true, useUpdates: () => native,
      UpdateCheckResultNotAvailableReason: { UPDATE_PREVIOUSLY_FAILED: "failed" },
      checkForUpdateAsync: async () => {
        calls.push("check");
        if (fail) throw new Error("offline");
        native.lastCheckForUpdateTimeSinceRestart = new Date();
        return { isAvailable: false, reason: "noUpdateAvailableOnServer" };
      },
      fetchUpdateAsync: async () => { calls.push("download"); native.isUpdatePending = true; return { isNew: true }; },
      reloadAsync: async () => { calls.push("restart"); },
    },
  };
  vm.runInNewContext(transpile("src/components/app-updates.tsx"), { exports, __DEV__: dev, require: name => modules[name] ?? {} });
  const render = () => { index = 0; return exports.AppUpdates({ version: "1.0" }); };
  const button = () => render().props.children.find(child => child?.type === "Pressable")?.props;
  const tap = async () => { button().onPress(); await new Promise(setImmediate); };
  return { native, calls, button, tap, labels: () => textsOf(render()) };
}

test("settings distinguishes checking, current, available, and downloaded without changing the running ID", async () => {
  const { native, calls, button, tap, labels } = setup();
  assert.ok(labels().includes("Not checked this session"));
  assert.ok(labels().includes("1.0 · production"));
  assert.deepEqual(calls, []);
  native.isChecking = true;
  assert.ok(button().disabled);
  native.isChecking = false;
  await tap();
  assert.ok(labels().includes("Up to date for this build"));
  native.isUpdateAvailable = true;
  assert.ok(labels().includes("Download update"));
  await tap();
  assert.ok(labels().includes("Restart to apply"));
  assert.ok(labels().includes("ID running-id"));
  assert.deepEqual(calls, ["check", "download"]);
  await tap();
  assert.deepEqual(calls, ["check", "download", "restart"]);
});

test("offline checks cannot claim a current update and protected launches offer no reload", async () => {
  const offline = setup({ fail: true });
  offline.native.lastCheckForUpdateTimeSinceRestart = new Date();
  await offline.tap();
  assert.ok(offline.labels().includes("Couldn’t verify latest update"));
  assert.ok(!offline.labels().includes("Up to date for this build"));
  for (const config of [{ dev: true }, { emergency: true }]) {
    const screen = setup(config);
    screen.native.isUpdatePending = true;
    assert.equal(screen.button(), undefined);
  }
});
