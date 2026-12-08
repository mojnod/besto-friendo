import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const DAY = 86_400_000;
function load({ stored = null, rated = 25, available = true } = {}) {
  const calls = [];
  const storage = { getItem: async () => stored, setItem: async (key, value) => { calls.push(["setItem", JSON.parse(value)]); } };
  const storeReview = { isAvailableAsync: async () => available, requestReview: async () => { calls.push(["requestReview"]); } };
  const library = Array.from({ length: 30 }, (_, i) => ({ id: i, score: i < rated ? 8 : null }));
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync("src/data/review-prompt.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, {
    exports, JSON, Number, Date, Promise, setTimeout: (fn) => fn(),
    require: (name) => name === "@react-native-async-storage/async-storage" ? { __esModule: true, default: storage }
      : name === "expo-store-review" ? storeReview
      : name === "./quick-log" ? { getActiveQuickLogUserId: () => "me", getCachedQuickLogLibrary: () => library } : {},
  });
  return { ...exports, calls };
}
const settled = { firstOpenedAt: 0, sessions: 9, lastAskedAt: null };

test("asks only a member who has used the app a week, opened it five times and rated twenty titles", () => {
  const { mayAsk } = load();
  const now = 30 * DAY;
  assert.equal(mayAsk(settled, 20, now, 0), true);
  assert.equal(mayAsk({ ...settled, firstOpenedAt: now - 6 * DAY }, 20, now, 0), false, "under a week");
  assert.equal(mayAsk({ ...settled, sessions: 4 }, 20, now, 0), false, "four opens");
  assert.equal(mayAsk(settled, 19, now, 0), false, "nineteen ratings");
});

test("at most once every 90 days, and never right after another popup", () => {
  const { mayAsk } = load();
  const now = 200 * DAY;
  assert.equal(mayAsk({ ...settled, lastAskedAt: now - 89 * DAY }, 30, now, 0), false);
  assert.equal(mayAsk({ ...settled, lastAskedAt: now - 90 * DAY }, 30, now, 0), true);
  assert.equal(mayAsk(settled, 30, now, now - 10_000), false, "the episode prompt showed 10 seconds ago");
});

test("a high new rating asks a qualifying member once, and records it so the cooldown applies", async () => {
  const m = load({ stored: JSON.stringify({ firstOpenedAt: 1, sessions: 8, lastAskedAt: null }) });
  await m.maybeAskForReview(40 * DAY);
  assert.deepEqual(m.calls.map((call) => call[0]), ["setItem", "requestReview"]);
  assert.equal(m.calls[0][1].lastAskedAt, 40 * DAY);
  await m.maybeAskForReview(41 * DAY);
  assert.equal(m.calls.filter((call) => call[0] === "requestReview").length, 1, "not again inside 90 days");
});

test("a low or unchanged rating is not a good moment; a device without Play review is never asked", async () => {
  const m = load({ stored: JSON.stringify({ firstOpenedAt: 1, sessions: 8, lastAskedAt: null }) });
  m.noteRatingSaved(null, 7.5);
  m.noteRatingSaved(9, 9);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(m.calls.length, 0);
  const none = load({ stored: JSON.stringify({ firstOpenedAt: 1, sessions: 8, lastAskedAt: null }), available: false });
  await none.maybeAskForReview(40 * DAY);
  assert.ok(!none.calls.some((call) => call[0] === "requestReview"));
});

test("each app open counts, starting the clock on the first", async () => {
  const m = load();
  await m.noteAppOpened(5 * DAY);
  await m.noteAppOpened(6 * DAY);
  assert.deepEqual(m.calls.at(-1)[1], { firstOpenedAt: 5 * DAY, sessions: 2, lastAskedAt: null });
});
