import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

test("background polling leaves unread state intact and counts non-social rows before filtering", async () => {
  const { unreadSocialNotifications } = loadModule("src/data/anilist/notifications.ts", {
    "./client": { gql: async (query, _, options) => {
      assert.match(query, /notifications\(resetNotificationCount: false\)/);
      assert.equal(options.cacheMs, 0);
      assert.equal(options.auth, true);
      return { Viewer: { unreadNotificationCount: 2 }, Page: { notifications: [
        {}, { id: 2, type: "ACTIVITY_MESSAGE", activityId: 88 }, { id: 1, type: "FOLLOWING" },
      ] } };
    } },
  });
  const items = await unreadSocialNotifications();
  assert.equal(items.length, 1);
  assert.equal(items[0].route.id, "88");
});

test("an opt-in registers polling, groups likes, filters old and hidden activity and stops on opt-out", async () => {
  const storage = new Map();
  let run, registered = false, account = "a";
  const sent = [];
  const like = { type: "ACTIVITY_LIKE", route: { kind: "post", id: "42" }, createdAt: new Date(2000).toISOString(), user: { id: "2", name: "Jo" } };
  const alerts = loadModule("src/data/social-alerts.ts", {
    "./languages": { notificationStrings: async () => key => key },
    "react-native": { Platform: { OS: "android" } },
    "expo-task-manager": { defineTask: (_, task) => { run = task; }, isTaskRegisteredAsync: async () => registered },
    "expo-background-task": {
      BackgroundTaskResult: { Success: 1, Failed: 2 },
      registerTaskAsync: async (_, options) => { assert.equal(options.minimumInterval, 15); registered = true; },
      unregisterTaskAsync: async () => { registered = false; },
    },
    "expo-notifications": {
      AndroidImportance: { DEFAULT: 3, NONE: 0 },
      getPermissionsAsync: async () => ({ granted: true }),
      getNotificationChannelAsync: async () => ({ importance: 3 }),
      setNotificationChannelAsync: async () => {},
      getPresentedNotificationsAsync: async () => [],
      scheduleNotificationAsync: async (item) => sent.push(item),
    },
    "./session": { loadSession: async () => ({ user: { id: account } }), currentUserId: () => account, onSessionChange() {} },
    "./blocks": { readHiddenIds: async () => new Set(["3"]) },
    "./local-store": {
      readLocal: async (key, id, fallback) => storage.get(key + id) ?? fallback,
      writeLocal: async (key, id, value) => storage.set(key + id, value),
    },
    "./anilist/notifications": { notificationText: item => item.text, unreadSocialNotifications: async () => [
      { ...like, id: "5" }, { ...like, id: "4", user: { id: "4" } },
      { ...like, id: "3", user: { id: "3" } },
      { ...like, id: "2", createdAt: new Date(0).toISOString() },
      { ...like, id: "1", type: "ACTIVITY_MESSAGE" },
    ] },
  });
  await alerts.saveSocialPrefs("a", { likes: 1000 });
  assert.equal(registered, true);
  assert.equal(await run({}), 1);
  assert.equal(await run({}), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].content.body, "2 new likes on your post");
  assert.equal(sent[0].content.data.route.id, "42");
  account = "b";
  assert.equal(await run({}), 1);
  assert.equal(sent.length, 1);
  account = "a";
  await alerts.saveSocialPrefs("a", {});
  assert.equal(registered, false);
});
