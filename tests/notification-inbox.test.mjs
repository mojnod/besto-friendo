import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";

function load(path, requires) {
  const source = ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Map, Set, Error, Date, Math, Number, Array, require: (name) => { if (!(name in requires)) throw new Error(`unexpected import ${name}`); return requires[name]; } });
  return exports;
}

const row = (id, over = {}) => ({ id, message: `Episode ${id} is out`, read: false, created_at: `2026-01-0${id}T00:00:00Z`, notification_type: "episode", source_key: null, ...over });
const follower = (id, name) => row(id, { message: `${name} started following you`, notification_type: "follow", source_key: `follow:${name}` });

// The data modules are stubs that record what they were asked, so the tests see which queries the inbox makes.
function setup({ rows, following = new Set(), followingFails = false, deviceStore = new Map(), pictures = new Map() }) {
  const calls = { fetch: 0, sources: [], actors: [], refreshed: [], targets: [], targetSignals: [], following: [], signals: [] };
  let current = rows;
  const deviceCache = {
    readDeviceCache: async (key) => (deviceStore.has(key) ? JSON.parse(deviceStore.get(key)) : null),
    writeDeviceCache: (key, value) => { deviceStore.set(key, JSON.stringify(value)); },
    removeDeviceCache: (key) => { deviceStore.delete(key); },
  };
  const notifications = {
    fetchNotifications: async (signal) => { calls.fetch++; calls.signals.push(signal); return current; },
    loadNotificationActors: async (list) => { calls.actors.push(list.map((r) => r.id)); return new Map(list.filter((r) => r.notification_type === "follow" || r.notification_type === "social_like").map((r) => [r.id, { userId: r.actorId ?? `u${r.id}`, username: r.actorId ?? `name${r.id}`, avatarUrl: null }])); },
    refreshNotificationActors: async (actors) => { calls.refreshed.push([...actors.keys()]); return new Map([...actors].map(([id, a]) => [id, pictures.has(a.userId) ? { ...a, avatarUrl: pictures.get(a.userId) } : a])); },
    loadFollowing: async (ids) => { calls.following.push(ids); if (followingFails) throw new Error("offline"); return new Set(ids.filter((id) => following.has(id))); },
  };
  const sources = { resolveNotificationSources: async (list) => { calls.sources.push(list.map((r) => r.id)); return new Map(list.map((r) => [r.id, { route: null, label: `source ${r.id}` }])); } };
  const targets = {
    isNewFollower: (r) => (r.notification_type ?? "").includes("follow"),
    resolveNotificationTargets: async (list, _actors, signal) => { calls.targetSignals.push(signal); calls.targets.push(list.map((r) => r.id)); return new Map(list.filter((r) => r.notification_type === "episode").map((r) => [r.id, { animeId: r.id * 10, title: `show ${r.id}`, cover: null, episode: r.id }])); },
  };
  const inbox = load("src/data/notification-inbox.ts", { "./keyed-cache": loadKeyedCache(deviceCache), "./notifications": notifications, "./notification-sources": sources, "./notification-targets": targets });
  return { calls, deviceStore, inbox, setRows: (next) => { current = next; } };
}
const ids = (map) => [...map.keys()].sort((a, b) => a - b);

// The count behind the bell.
function badge() {
  return load("src/data/notification-badge.ts", { react: { useSyncExternalStore: (_subscribe, read) => read() } });
}

test("the bell's count is set, read and forgotten", () => {
  const b = badge();
  assert.equal(b.getUnreadNotificationCount(), 0);
  b.setUnreadNotificationCount(4);
  assert.equal(b.getUnreadNotificationCount(), 4);
  b.forgetUnreadNotificationCount();
  assert.equal(b.getUnreadNotificationCount(), 0);
});

test("the count is never negative or fractional", () => {
  const b = badge();
  b.setUnreadNotificationCount(-3);
  assert.equal(b.getUnreadNotificationCount(), 0);
  b.setUnreadNotificationCount(2.9);
  assert.equal(b.getUnreadNotificationCount(), 2);
});

test("a count just set is fresh for a minute, so Home does not ask again, and one never set is not", () => {
  const b = badge();
  assert.equal(b.unreadCountIsFresh(), false, "nothing counted yet");
  b.setUnreadNotificationCount(0);
  assert.equal(b.unreadCountIsFresh(), true);
  assert.equal(b.unreadCountIsFresh(Date.now() + 61_000), false);
  b.forgetUnreadNotificationCount();
  assert.equal(b.unreadCountIsFresh(), false, "signing out forgets it");
});
