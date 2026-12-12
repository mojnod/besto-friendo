import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { jsxRuntime, loadModule, reactMock, transpile } from "./helpers/chart-mocks.mjs";

const settle = () => new Promise((resolve) => setImmediate(resolve));
const noop = () => {};

function provider() {
  const cells = [], effects = [], loads = [], snapshots = new Map();
  let index = 0, mounted = false, session, change;
  const slot = (create) => { const i = index++; return cells[i] ?? (cells[i] = create()); };
  const react = {
    ...reactMock,
    createContext: () => ({ Provider: "Provider" }),
    useRef: (current) => slot(() => ({ current })),
    useEffect: (effect) => { if (!mounted) effects.push(effect); },
    useState: (initial) => {
      const cell = slot(() => ({ value: typeof initial === "function" ? initial() : initial }));
      return [cell.value, (next) => { cell.value = typeof next === "function" ? next(cell.value) : next; }];
    },
  };
  const modules = {
    react, "react/jsx-runtime": jsxRuntime,
    "@react-native-async-storage/async-storage": { getItem: async () => null },
    "../design/notice-timer": { NoticeTimer: class { clear() {} } },
    "./same-content": loadModule("src/data/same-content.ts"),
    "./auth": { auth: { onAuthStateChange(callback) {
      session = callback;
      return { data: { subscription: { unsubscribe: noop } } };
    } } },
    "./catalog-api": { fetchPublicCatalog: async () => [] },
    "./quick-log": {
      readCachedQuickLogLibrary: async (id) => snapshots.get(id) ?? null,
      loadQuickLogLibrary: (id, options) => new Promise((resolve, reject) => loads.push({ id, options, resolve, reject })),
      getCachedQuickLogLibrary: (id) => snapshots.get(id),
      getCachedQuickLogEntry: () => null,
      subscribeQuickLogChanges: (listener) => { change = listener; return noop; },
      forgetQuickLogLibraries: noop,
    },
    "./title-page-cache": { forgetTitleDetails: noop }, "./notification-badge": { forgetUnreadNotificationCount: noop },
    "./profile-cache": { warmOwnProfile: noop, forgetProfileCaches: noop }, "./feed-cache": { forgetFeeds: noop },
    "./anilist/users": { forgetUserProfiles: noop }, "./anilist/media-cache": { forgetMediaCache: noop },
    "./anilist/client": { forgetAniListResponses: noop }, "./trending": { forgetTrending: noop },
    "./search": { forgetTitleSearches: noop }, "./airing-schedule": { forgetWeeklySchedules: noop },
    "./airing-alerts": { forgetAlertSchedules: noop, rescheduleAiringAlerts: async () => {} },
    "./device-cache": { clearDeviceCache: noop },
  };
  const exports = {};
  vm.runInNewContext(transpile("src/data/app-data.tsx"), { exports, AbortController, require: (name) => modules[name] ?? {} });
  const { AppDataProvider } = exports;
  const read = () => { index = 0; return AppDataProvider({}).props.value; };
  read();
  mounted = true;
  effects.forEach((run) => run());
  return { read, snapshots, loads, change, signIn: (id, event = "SIGNED_IN") => session(event, { user: { id } }), signOut: () => session("SIGNED_OUT", null) };
}

test("Home and provider share the cached library during startup, failure and forced refresh", async () => {
  const app = provider();
  const cached = [{ id: 7, watched: 2 }];
  app.snapshots.set("1", cached);
  app.signIn("1");
  const ready = app.read().refreshLibrary();
  await settle();
  assert.equal(app.loads.length, 1);
  assert.equal(app.loads[0].options.priority, "background");
  assert.equal(app.read().library, cached);
  assert.equal(app.read().libraryLoading, false);
  app.loads[0].reject(new Error("offline"));
  await ready;
  assert.equal(app.read().libraryFailed, true);
  assert.equal(app.read().library, cached);
  const pull = app.read().refreshLibrary(true);
  await settle();
  assert.equal(app.loads[1].options.force, true);
  app.loads[1].resolve([{ ...cached[0] }]);
  await pull;
  assert.equal(app.read().libraryFailed, false);
  assert.equal(app.read().library, cached);
  const edited = [{ id: 7, watched: 3 }];
  app.snapshots.set("1", edited);
  app.change("1", 7);
  assert.equal(app.read().library, edited);
  assert.equal(app.loads.length, 2);
});

test("stale session events and old requests cannot repopulate the library after sign-out", async () => {
  const app = provider();
  app.signIn("1");
  await settle();
  assert.equal(app.read().libraryLoading, true);
  assert.equal(app.loads[0].options.priority, "foreground");
  app.signOut();
  assert.equal(app.read().libraryUserId, null);
  assert.equal(app.read().libraryLoading, false);
  app.signIn("2");
  app.signIn("1", "INITIAL_SESSION");
  await settle();
  app.loads[1].resolve([]);
  await settle();
  app.loads[0].resolve([{ id: 1 }]);
  app.change("1", 1);
  await settle();
  assert.equal(app.read().libraryUserId, "2");
  assert.equal(app.read().library.length, 0);
  assert.equal(app.read().libraryLoading, false);
  assert.equal(app.read().libraryFailed, false);
  assert.equal(app.loads.length, 2);
});

test("an unavailable cold library stays distinct from a successful empty response", async () => {
  const app = provider();
  app.signIn("1");
  await settle();
  app.loads[0].reject(new Error("offline"));
  await settle();
  assert.equal(app.read().libraryLoading, false);
  assert.equal(app.read().libraryFailed, true);
  assert.equal(app.read().library.length, 0);
  const retry = app.read().refreshLibrary(true);
  await settle();
  app.loads[1].resolve([]);
  await retry;
  assert.equal(app.read().libraryFailed, false);
  assert.equal(app.read().library.length, 0);
});
