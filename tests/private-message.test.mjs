import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime } from "./helpers/chart-mocks.mjs";

function setup(response = true) {
  const state = [], notices = [], calls = [];
  let cursor = 0;
  const activity = loadModule("src/data/anilist/activity.ts", {
    "./client": { mutate: async (query, variables) => {
      calls.push({ query, variables });
      if (response instanceof Error) throw response;
      return { SaveMessageActivity: { id: 123, type: "MESSAGE", message: variables.message, createdAt: 1,
        recipient: { id: variables.recipientId }, isPrivate: response } };
    } },
  });
  const { PrivateMessageButton } = loadModule("src/components/private-message.tsx", {
    react: { useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    } },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { useWindowDimensions: () => ({ height: 700 }) },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 12 }) },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }) },
    "../data/app-data": { useNoticeActions: () => ({ showNotice: value => notices.push(value) }) },
    "../data/anilist/activity": activity,
    "./post-composer": { PostComposer: "Composer" },
  });
  const flatten = node => Array.isArray(node) ? node.flatMap(flatten) : node?.props ? [node, ...flatten(node.props.children)] : [];
  const render = () => { cursor = 0; return flatten(PrivateMessageButton({ recipientId: "42", name: "Sam" })); };
  const composer = () => render().find(node => node.type === "Composer")?.props;
  assert.equal(composer(), undefined);
  render().find(node => node.props.accessibilityLabel === "Send a private message to Sam").props.onPress();
  return { calls, notices, composer };
}

test("private profile composer sends only to the chosen recipient with the AniList private flag", async () => {
  const { calls, notices, composer } = setup();
  assert.equal(composer().submitLabel, "Send privately");
  assert.equal(calls.length, 0);
  await composer().onSubmit("Hello");
  assert.equal(calls.length, 1);
  assert.match(calls[0].query, /private: \$private/);
  assert.deepEqual({ ...calls[0].variables }, { recipientId: 42, message: "Hello", private: true, id: undefined });
  assert.equal(composer(), undefined);
  assert.deepEqual(notices, ["Private message sent to Sam"]);
});

test("a failed private send preserves the composer and never retries publicly", async () => {
  const { calls, notices, composer } = setup(new Error("Unavailable"));
  await assert.rejects(composer().onSubmit("Hello"), /Unavailable/);
  assert.ok(composer());
  assert.equal(notices.length, 0);
  assert.deepEqual(calls.map(call => call.variables.private), [true]);
});

test("an unconfirmed private flag never produces a success receipt", async () => {
  const { notices, composer } = setup(false);
  await composer().onSubmit("Hello");
  assert.match(notices[0], /did not confirm/);
});
