import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadModule } from "./helpers/chart-mocks.mjs";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

const source = ts.transpileModule(fs.readFileSync("src/data/quick-log.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const queueSource = ts.transpileModule(fs.readFileSync("src/data/entry-action-queue.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const title = { id: 42, kind: "anime", episodes: 12, watched: 2 };
const fuzzy = (date) => {
  if (!date) return null;
  const [year, month, day] = date.split("-").map(Number);
  return { year, month, day };
};

const rules = loadModule("src/data/quick-log-rules.ts", { "./anilist/media": { isoToFuzzy: fuzzy } });

function harness({
  device = memoryDeviceCache(),
  library = null,
  media = title,
  initialRow = { id: 123, status: "CURRENT", score: 7, progress: 2, notes: "Original note", repeat: 0, startedAt: fuzzy("2025-01-05"), completedAt: null },
  onListCollection,
  onLibraryBundle,
  onSaveLibraryFile,
} = {}) {
  const exports = {};
  const requests = [];
  const keyed = loadKeyedCache(device);
  const local = new Map();
  const jumps = [];
  let row = initialRow ? { ...initialRow, startedAt: initialRow.startedAt ? { ...initialRow.startedAt } : null, completedAt: initialRow.completedAt ? { ...initialRow.completedAt } : null } : null;
  const statuses = { watching: "CURRENT", completed: "COMPLETED", plan: "PLANNING" };
  vm.runInNewContext(source, {
    exports,
    require(name) {
      switch (name) {
        case "./activity-progress": return { rememberProgressJump: async (id, jump) => { if (id === "1") jumps.push(jump); } };
        case "./quick-log-rules": return rules;
        case "./keyed-cache": return keyed;
        case "./library-file": return { readLibrarySnapshot: async () => library, saveLibraryFile: (...args) => onSaveLibraryFile?.(...args) };
        case "./device-cache": return device;
        case "./session": return { currentUserId: () => "1", loadSession: async () => ({ user: { id: "1" } }) };
        case "./release": return { titleIsUnreleased: async () => false };
        case "./local-store": return {
          readLocal: async (name, id, fallback) => local.get(name + id) ?? fallback,
          updateLocal: async (name, id, fallback, update) => local.set(name + id, update(local.get(name + id) ?? fallback)),
        };
        case "./feed-cache": return { invalidateFeeds() {} };
        case "./recommendation-cache": return { markRecommendationsStale: async () => undefined };
        case "./persona-progress": return { notePersonaProgress: async () => undefined };
        case "./anilist/media-cache": return {
          cachedMedia: (id) => Array.isArray(media) ? media.find((item) => item.id === id) ?? null : (media?.id === id ? media : null),
          rememberMedia: (rows) => rows,
        };
        case "./anilist/media": return { mediaToAnime: (media) => media, isoToFuzzy: fuzzy, fuzzyToIso: (date) => date && [date.year, date.month, date.day].map((part) => String(part).padStart(2, "0")).join("-") };
        case "./anilist/library": return {
          fetchOwnEntry: async () => { requests.push({ read: true }); return { entry: row, favourite: false }; },
          ...(onLibraryBundle ? { fetchLibraryBundle: async (id, _signal, priority, force) => { requests.push({ bundle: id, force }); return onLibraryBundle(id, priority, force, exports); } } : {}),
          fetchListCollection: async (_id, kind, _signal, _priority, force) => { requests.push({ list: kind, force }); return onListCollection ? onListCollection(kind, force, exports) : []; },
          fetchFavouriteIds: async (_id, kind, _signal, _priority, force) => { requests.push({ favourites: kind, force }); return []; },
          saveEntry: async (_id, changes) => { requests.push({ write: { ...changes } }); row = { id: row?.id ?? 456, ...(row ?? {}), ...changes }; return row; },
          deleteEntry: async (id) => { requests.push({ delete: id }); row = null; },
          setFavourite: async (_kind, _id, want) => { requests.push({ favourite: want }); return want; },
          appStatus: (value) => value === "REPEATING" ? "watching" : Object.keys(statuses).find((key) => statuses[key] === value) ?? null,
          aniListStatus: (value, previous) => value === "watching" && previous === "REPEATING" ? "REPEATING" : statuses[value],
          entryScore: (value) => value ?? null,
        };
        default: return {};
      }
    },
  });
  return { ...exports, requests, jumps };
}

function queueHarness(quickLogMock) {
  const exports = {};
  vm.runInNewContext(queueSource, {
    exports,
    require: (name) => (name === "./quick-log" ? quickLogMock : {}),
  });
  return exports.createEntryActionQueue();
}

test("a manual jump saves once and expands only the matching local feed post", async () => {
  for (const [kind, status, before, after] of [["anime", "watched episode", 0, 5], ["manga", "read chapter", 170, 177]]) {
    const media = { ...title, kind, episodes: 0 };
    const log = harness({ media, initialRow: { id: 123, status: "CURRENT", progress: before, updatedAt: 1000 } });
    const original = await log.loadQuickLogEntry("1", 42);
    await log.saveQuickLogEntry("1", 42, original, { ...original, episodes: after }, false);
    assert.equal(log.requests.filter((r) => r.write).length, 1);
    const { displayProgress } = loadModule("src/data/activity-progress.ts", {
      "./session": { currentUserId: () => "1" },
      "./local-store": { readLocalSync: () => log.jumps },
    });
    const post = { user: { id: "1" }, media, status, progress: String(after), createdAt: new Date(1000000).toISOString() };
    assert.equal(displayProgress(post), (before + 1) + " - " + after);
    assert.equal(displayProgress({ ...post, user: { id: "2" } }), post.progress);
    assert.equal(displayProgress({ ...post, media: { id: 43 } }), post.progress);
    assert.equal(displayProgress({ ...post, createdAt: new Date(0).toISOString() }), post.progress);
    assert.equal(displayProgress({ ...post, progress: "2 - 5" }), "2 - 5");
  }
});

test("the editor gets progress, current dates and notes from one AniList entry", async () => {
  const log = harness();
  const snapshot = await log.loadQuickLogEditor("1", 42);
  assert.equal(snapshot.entry.episodes, 2);
  assert.equal(snapshot.note, "Original note");
  assert.equal(snapshot.watch.startDate, "2025-01-05");
  assert.equal(snapshot.sessions[0].startDate, snapshot.watch.startDate);
  assert.deepEqual(log.requests, [{ read: true }]);
});

test("progress, date edits, and a note are sent in one write without resending the member's rating", async () => {
  const log = harness();
  const { entry, watch } = await log.loadQuickLogEditor("1", 42);
  const fields = { ...log.quickLogDateChanges(watch, "", ""), notes: "Updated note" };
  const stored = await log.saveQuickLogEntry("1", 42, entry, { ...entry, episodes: 3 }, false, 12, { fields });
  assert.equal(stored.episodes, 3);
  assert.equal(stored.score, 7);
  assert.deepEqual(log.requests, [{ read: true }, { write: { progress: 3, startedAt: null, notes: "Updated note" } }]);
});

test("concurrent next-episode actions use the last confirmed progress and a fresh entry needs no extra read", async () => {
  const log = harness();
  await log.loadQuickLogEntry("1", 42);
  const results = await Promise.all([log.logNextQuickLogEpisode(title), log.logNextQuickLogEpisode(title)]);
  assert.deepEqual(results.map((result) => result.entry.episodes), [3, 4]);
  assert.deepEqual(log.requests, [{ read: true }, { write: { progress: 3 } }, { write: { progress: 4 } }]);
});

test("clearing an existing entry deletes it without immediately recreating it with cleared fields", async () => {
  const log = harness();
  const { entry } = await log.loadQuickLogEditor("1", 42);
  const stored = await log.saveQuickLogEntry("1", 42, entry, log.emptyQuickLogEntry, false, 12, {
    fields: { notes: null, startedAt: null },
  });
  assert.equal(stored.status, null);
  assert.deepEqual(log.requests, [{ read: true }, { delete: 123 }]);
});

test("a fresh saved library survives a cold start and an explicit refresh bypasses it", async () => {
  const log = harness({ library: { rows: [{ ...title, score: 7 }], syncedAt: Date.now() } });
  const library = await log.loadQuickLogLibrary("1");
  assert.equal(library[0].id, 42);
  assert.deepEqual(log.requests, []);
  await log.loadQuickLogLibrary("1", { force: true });
  assert.deepEqual(log.requests, [
    { list: "anime", force: true }, { list: "manga", force: true },
    { favourites: "anime", force: true }, { favourites: "manga", force: true },
  ]);
});

test("a fresh saved entry restores the editor's exact progress, note and dates after a restart", async () => {
  const disk = memoryDeviceCache();
  const writeOptions = [];
  const device = { ...disk, writeDeviceCache: (key, value, options) => {
    if (key.startsWith("recent-library-entry:1:")) writeOptions.push(options);
    disk.writeDeviceCache(key, value);
  } };
  const first = harness({ device });
  await first.loadQuickLogEditor("1", 42);
  const restarted = harness({ device });
  const restored = await restarted.loadQuickLogEditor("1", 42);
  assert.equal(restored.entry.episodes, 2);
  assert.equal(restored.note, "Original note");
  assert.equal(restored.watch.startDate, "2025-01-05");
  assert.deepEqual(restarted.requests, []);
  assert.equal(writeOptions[0].sealed, true);
  await restarted.loadQuickLogEditor("1", 42, { cacheMs: 0 });
  assert.deepEqual(restarted.requests, [{ read: true }]);
});

test("rating preserves order, progress moves the edited row first and removal keeps other rows intact", async () => {
  const rows = [41, 42, 43].map(id => ({ ...title, id, score: 7, status: "watching" }));
  const log = harness({ library: { rows, syncedAt: Date.now() } });
  const original = await log.loadQuickLogLibrary("1");
  const entry = log.getCachedQuickLogEntryForActiveUser(42);
  const rated = await log.saveQuickLogEntry("1", 42, entry, { ...entry, score: 8 }, false, 12);
  const ratedRows = log.getCachedQuickLogLibrary("1");
  assert.equal(ratedRows[1].score, 8);
  assert.equal(original[1].score, 7);
  assert.equal(ratedRows[0], original[0]);
  const progressed = await log.saveQuickLogEntry("1", 42, rated, { ...rated, episodes: 3 }, false, 12);
  const next = log.getCachedQuickLogLibrary("1");
  assert.deepEqual(Array.from(next, item => item.id), [42, 41, 43]);
  await log.saveQuickLogEntry("1", 42, progressed, log.emptyQuickLogEntry, false, 12);
  assert.deepEqual(Array.from(log.getCachedQuickLogLibrary("1"), item => item.id), [41, 43]);
  assert.equal(next.length, 3);
});

test("deleting after restoring a fresh library fetches entry meta so deleteEntry runs", async () => {
  const log = harness({ library: { rows: [{ ...title, score: 7, status: "watching", listEntryId: 123 }], syncedAt: Date.now() } });
  await log.loadQuickLogLibrary("1");
  const entry = log.getCachedQuickLogEntry("1", 42);
  const stored = await log.saveQuickLogEntry("1", 42, entry, log.emptyQuickLogEntry, false, 12);
  assert.equal(stored.status, null);
  assert.deepEqual(log.requests, [{ read: true }, { delete: 123 }]);
});

test("completing a rewatch after restoring a fresh library fetches meta to preserve dates and increment repeat", async () => {
  const log = harness({
    library: { rows: [{ ...title, status: "watching", watched: 10, rewatches: 1, listEntryId: 123 }], syncedAt: Date.now() },
    initialRow: { id: 123, status: "REPEATING", score: 8, progress: 10, notes: "", repeat: 1, startedAt: fuzzy("2025-01-05"), completedAt: null },
  });
  await log.loadQuickLogLibrary("1");
  const entry = log.getCachedQuickLogEntry("1", 42);
  const stored = await log.saveQuickLogEntry("1", 42, entry, { ...entry, status: "completed" }, false, 12);
  assert.equal(stored.status, "completed");
  assert.deepEqual(log.requests[0], { read: true });
  assert.equal(log.requests[1].write.status, "COMPLETED");
  assert.equal(log.requests[1].write.progress, 12);
  assert.equal(log.requests[1].write.repeat, 2);
  assert.equal(log.requests[1].write.startedAt, undefined);
  assert.ok(log.requests[1].write.completedAt);
  assert.equal(log.quickLogEntryDates("1", 42)?.startedAt, "2025-01-05");
  assert.equal(log.quickLogEntryDates("1", 42)?.repeat, 2);

  const favLog = harness({ library: { rows: [{ ...title, score: 7 }], syncedAt: Date.now() } });
  await favLog.loadQuickLogLibrary("1");
  const favEntry = favLog.getCachedQuickLogEntry("1", 42);
  await favLog.saveQuickLogEntry("1", 42, favEntry, { ...favEntry, favorite: true }, false, 12);
  assert.deepEqual(favLog.requests, [{ favourite: true }]);
});

test("note-only save on an unlisted title sends status PLANNING", async () => {
  const log = harness({ initialRow: null });
  const stored = await log.saveQuickLogEntry("1", 42, log.emptyQuickLogEntry, log.emptyQuickLogEntry, false, 12, {
    fields: { notes: "Watch later" },
  });
  assert.equal(stored.status, "plan");
  assert.deepEqual(log.requests, [{ read: true }, { write: { status: "PLANNING", notes: "Watch later" } }]);
});

test("forced loadQuickLogLibrary refresh retries once when a concurrent write lands", async () => {
  let animeCalls = 0;
  let concurrentWrite;
  const log = harness({
    library: { rows: [{ ...title, score: 7, status: "watching" }], syncedAt: Date.now() },
    onListCollection: async (kind, _force, api) => {
      if (kind !== "anime") return [];
      animeCalls++;
      if (animeCalls === 1) {
        const current = api.getCachedQuickLogEntry("1", 42);
        concurrentWrite = api.saveQuickLogEntry("1", 42, current, { ...current, score: 9 }, false, 12);
        await concurrentWrite;
        return [];
      }
      return [{ id: 123, mediaId: 42, status: "CURRENT", score: 9, progress: 2, repeat: 0, startedAt: fuzzy("2025-01-05"), completedAt: null, media: { ...title } }];
    },
  });
  await log.loadQuickLogLibrary("1");
  const refreshed = await log.loadQuickLogLibrary("1", { force: true });
  await concurrentWrite;
  assert.equal(animeCalls, 2);
  assert.equal(refreshed[0]?.score, 9);
  assert.equal(log.libraryIsFresh("1"), true);
  assert.deepEqual(
    log.requests.filter((item) => item.list === "anime"),
    [{ list: "anime", force: true }, { list: "anime", force: true }],
  );
});

test("queued entry actions roll back to the pre-optimistic entry when an earlier queued tap fails", async () => {
  const S0 = { score: null, status: null, favorite: false, episodes: 0, following: false };
  const shown = [];
  const plain = (value) => JSON.parse(JSON.stringify(value));
  let rejectSave;
  let rejectRecovery;
  let saveCalls = 0;
  let shouldSucceed = false;
  const apply = queueHarness({
    getCachedQuickLogEntry: () => null,
    quickWatchStep: () => ({ next: "watching" }),
    saveQuickLogEntry: async (_userId, _mediaId, previous, next) => {
      saveCalls++;
      if (shouldSucceed) return { ...previous, ...next };
      return new Promise((_resolve, reject) => { rejectSave = reject; });
    },
    loadQuickLogEntry: () => new Promise((_resolve, reject) => { rejectRecovery = reject; }),
  });

  const tap1 = apply({ userId: "1", anime: title, shown: S0, change: { favorite: true }, show: (entry) => shown.push(plain(entry)) });
  const tap2 = apply({ userId: "1", anime: title, shown: shown[0], change: { status: "plan" }, show: (entry) => shown.push(plain(entry)) });
  await Promise.resolve();
  rejectSave(new Error("Offline"));
  await assert.rejects(tap1, { message: "Offline" });
  await assert.rejects(tap2, { message: "This change could not be saved." });
  assert.equal(saveCalls, 1);
  assert.deepEqual(shown, [
    { ...S0, favorite: true },
    { ...S0, favorite: true, status: "plan" },
    S0,
  ]);

  // Taps queued while recovery is still in flight still roll back to S0 if recovery fails.
  const tap3 = apply({ userId: "1", anime: title, shown: S0, change: { score: 8 }, show: (entry) => shown.push(plain(entry)) });
  const tap4 = apply({ userId: "1", anime: title, shown: shown.at(-1), change: { favorite: true }, show: (entry) => shown.push(plain(entry)) });
  rejectRecovery(new Error("Still offline"));
  await assert.rejects(tap3, { message: "This change could not be saved." });
  await assert.rejects(tap4, { message: "This change could not be saved." });
  assert.deepEqual(shown.at(-1), S0);
  rejectRecovery(new Error("Still offline"));
  await new Promise(setImmediate);

  shouldSucceed = true;
  const stored = await apply({ userId: "1", anime: title, shown: S0, change: { favorite: true }, show: (entry) => shown.push(plain(entry)) });
  assert.deepEqual(plain(stored), { ...S0, favorite: true });
});

const plain = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

test("LIBRARY_FRESH_MS is 20 minutes and fetchLibraryBundle saves EntryMeta and customLists for cold-start hydration", async () => {
  let savedSnapshot = null;
  const first = harness({
    onSaveLibraryFile: (_userId, rows, _saved, syncedAt, metas) => {
      savedSnapshot = { rows, syncedAt, metas };
    },
    onLibraryBundle: async () => ({
      anime: [{
        id: 123, mediaId: 42, status: "REPEATING", score: 8, progress: 10, notes: "Great rewatch",
        repeat: 1, startedAt: fuzzy("2025-01-05"), completedAt: null, updatedAt: 1700,
        customLists: { Favorites: true, Hidden: false },
        media: { ...title },
      }],
      manga: [],
      favouriteAnime: [42],
      favouriteManga: [],
    }),
  });
  assert.equal(first.LIBRARY_FRESH_MS, 20 * 60_000);
  await first.loadQuickLogLibrary("1");
  assert.deepEqual(plain(first.requests), [{ bundle: 1 }]);
  assert.ok(savedSnapshot?.metas?.["42"]);
  assert.deepEqual(plain(savedSnapshot.metas["42"].customLists), ["Favorites"]);

  const restarted = harness({ library: savedSnapshot });
  await restarted.loadQuickLogLibrary("1");
  assert.deepEqual(plain(restarted.requests), []);
  const editor = await restarted.loadQuickLogEditor("1", 42);
  assert.equal(editor.note, "Great rewatch");
  assert.equal(editor.watch.startDate, "2025-01-05");
  assert.deepEqual(plain(restarted.getCachedCustomLists("1", 42)), { enabled: ["Favorites"], onList: true });
  assert.deepEqual(plain(restarted.requests), []);

  // Rewatch completion uses hydrated meta without an extra fetchOwnEntry read.
  const entry = restarted.getCachedQuickLogEntry("1", 42);
  const completed = await restarted.saveQuickLogEntry("1", 42, entry, { ...entry, status: "completed" }, false, 12);
  assert.equal(completed.status, "completed");
  assert.equal(restarted.requests.length, 1);
  assert.equal(restarted.requests[0].write.repeat, 2);
});

test("custom-lists uses hydrated metaCache without a read and updates metaCache on save", async () => {
  const log = harness({
    library: {
      rows: [{ ...title, score: 8, status: "watching", listEntryId: 123 }],
      syncedAt: Date.now(),
      metas: { 42: { listEntryId: 123, aniStatus: "CURRENT", repeat: 0, startedAt: null, completedAt: null, updatedAt: null, note: "", customLists: ["Faves"] } },
    },
  });
  await log.loadQuickLogLibrary("1");

  const customSource = ts.transpileModule(fs.readFileSync("src/data/custom-lists.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const customCalls = [];
  const customLists = {};
  vm.runInNewContext(customSource, {
    exports: customLists,
    require(name) {
      if (name === "./quick-log") return log;
      if (name === "./anilist/library") return { LIST_WRITE: ["library", "profile", "activity"] };
      if (name === "./auth") return { currentViewer: () => ({ id: 1, animeCustomLists: ["Faves", "Weekend"], mangaCustomLists: [] }), refreshViewer: async () => null };
      if (name === "./anilist/client") return {
        gql: async (query, variables) => { customCalls.push({ gql: query, variables }); return { MediaList: null }; },
        mutate: async (query, variables, options) => { customCalls.push({ mutate: query, variables, options }); return { SaveMediaListEntry: { id: 123 } }; },
      };
      return {};
    },
  });

  const state = await customLists.loadCustomLists(42, "anime");
  assert.deepEqual(plain(state), { names: ["Faves", "Weekend"], enabled: ["Faves"], onList: true });
  assert.equal(customCalls.length, 0);

  await customLists.saveCustomLists(42, ["Faves", "Weekend"], true);
  assert.equal(customCalls.length, 1);
  assert.deepEqual(plain(log.getCachedCustomLists("1", 42)), { enabled: ["Faves", "Weekend"], onList: true });
});

test("fetchLibraryBundle sends one aliased query and only fetches remaining pages when needed", async () => {
  const libSource = ts.transpileModule(fs.readFileSync("src/data/anilist/library.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const calls = [];
  const lib = {};
  let hasMore = false;
  vm.runInNewContext(libSource, {
    exports: lib,
    require(name) {
      if (name === "./media") return { MEDIA_TASTE: "id" };
      if (name === "./client") return {
        gql: async (query, variables, options) => {
          calls.push({ query, variables, options });
          if (query.includes("anime: MediaListCollection")) {
            return {
              anime: { hasNextChunk: hasMore, lists: [{ name: "Watching", isCustomList: false, entries: [{ id: 1, mediaId: 10, media: { id: 10 } }] }] },
              manga: { hasNextChunk: false, lists: [{ name: "Reading", isCustomList: false, entries: [{ id: 2, mediaId: 20, media: { id: 20 } }] }] },
              User: { favourites: { anime: { nodes: [{ id: 10 }], pageInfo: { hasNextPage: false } }, manga: { nodes: [], pageInfo: { hasNextPage: hasMore } } } },
            };
          }
          if (query.includes("MediaListCollection")) return { MediaListCollection: { hasNextChunk: false, lists: [{ name: "Completed", isCustomList: false, entries: [{ id: 3, mediaId: 30, media: { id: 30 } }] }] } };
          return { User: { favourites: { manga: { nodes: [{ id: 99 }], pageInfo: { hasNextPage: false } } } } };
        },
        mutate: async () => ({}),
      };
      return {};
    },
  });

  const single = await lib.fetchLibraryBundle(7);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.keep, false);
  assert.deepEqual(plain(calls[0].options.cacheTags), ["library"]);
  assert.deepEqual(plain(single.anime.map((e) => e.mediaId)), [10]);
  assert.deepEqual(plain(single.manga.map((e) => e.mediaId)), [20]);
  assert.deepEqual(plain(single.favouriteAnime), [10]);
  assert.deepEqual(plain(single.favouriteManga), []);

  calls.length = 0;
  hasMore = true;
  const paged = await lib.fetchLibraryBundle(7);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].variables.chunk, 2);
  assert.equal(calls[2].variables.page, 2);
  assert.deepEqual(plain(paged.anime.map((e) => e.mediaId)), [10, 30]);
  assert.deepEqual(plain(paged.favouriteManga), [99]);
});

test("fetchLibraryBundle asks for favourites pages 2 to 9 in one request, and carries on after a full page 9", async () => {
  const libSource = ts.transpileModule(fs.readFileSync("src/data/anilist/library.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const ids = (page) => Array.from({ length: 25 }, (_, index) => page * 100 + index);
  const run = async (favourites) => {
    const calls = [];
    const lib = {};
    vm.runInNewContext(libSource, {
      exports: lib,
      require(name) {
        if (name === "./media") return { MEDIA_TASTE: "id" };
        if (name === "./client") return {
          gql: async (query, variables) => {
            calls.push({ query, variables });
            if (query.includes("anime: MediaListCollection")) return {
              anime: { hasNextChunk: false, lists: [] }, manga: { hasNextChunk: false, lists: [] },
              User: { favourites: { anime: { nodes: ids(1).map((id) => ({ id })), pageInfo: { hasNextPage: true, lastPage: 12 } }, manga: { nodes: [], pageInfo: { hasNextPage: false, lastPage: 1 } } } },
            };
            if (query.includes("p2: favourites")) {
              const pages = [...query.matchAll(/p(\d+): favourites/g)].map((match) => Number(match[1]));
              return { User: Object.fromEntries(pages.map((page) => [`p${page}`, { anime: { nodes: page <= favourites ? ids(page).map((id) => ({ id })) : [] } }])) };
            }
            return { User: { favourites: { anime: { nodes: variables.page <= favourites ? ids(variables.page).map((id) => ({ id })) : [], pageInfo: { hasNextPage: false } } } } };
          },
          mutate: async () => ({}),
        };
        return {};
      },
    });
    return { bundle: await lib.fetchLibraryBundle(7), calls };
  };

  const few = await run(4);
  assert.equal(few.calls.length, 2);
  assert.equal([...few.calls[1].query.matchAll(/favourites/g)].length, 8);
  assert.equal(few.bundle.favouriteAnime.length, 100);
  assert.deepEqual(plain(few.bundle.favouriteAnime.slice(24, 27)), [124, 200, 201]);

  const many = await run(10);
  assert.equal(many.calls.length, 3);
  assert.equal(many.calls[2].variables.page, 10);
  assert.equal(many.bundle.favouriteAnime.length, 250);
});

test("fetchFollowingIds persists via keyed cache and refreshes on setFollowing and forgetFollowingIds", async () => {
  const disk = memoryDeviceCache();
  const actSource = ts.transpileModule(fs.readFileSync("src/data/anilist/activity.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadActivity = (calls) => {
    const keyed = loadKeyedCache(disk);
    const exports = {};
    let isFollowing = false;
    vm.runInNewContext(actSource, {
      exports,
      require(name) {
        if (name === "../keyed-cache") return keyed;
        if (name === "./media") return { MEDIA_CARD: "id" };
        if (name === "./media-cache") return { rememberMedia: (rows) => rows };
        if (name === "./client") return {
          onAniListForget() {},
          gql: async (query, variables, options) => {
            calls.push({ gql: query, variables, options });
            if (query.includes("isFollowing")) return { User: { isFollowing } };
            return { Page: { pageInfo: { hasNextPage: false }, following: [{ id: 100, name: "a" }, { id: 200, name: "b" }] } };
          },
          mutate: async (query, variables, options) => {
            calls.push({ mutate: query, variables, options });
            isFollowing = true;
            return { ToggleFollow: { isFollowing: true } };
          },
        };
        return {};
      },
    });
    return exports;
  };

  const calls1 = [];
  const act1 = loadActivity(calls1);
  assert.deepEqual(plain(await act1.fetchFollowingIds("1")), ["100", "200"]);
  assert.equal(calls1.length, 1);

  const calls2 = [];
  const act2 = loadActivity(calls2);
  assert.deepEqual(plain(await act2.fetchFollowingIds("1")), ["100", "200"]);
  assert.equal(calls2.length, 0);

  await act2.setFollowing("300", true);
  assert.deepEqual(plain(await act2.fetchFollowingIds("1")), ["100", "200", "300"]);
  act2.forgetFollowingIds();
});

test("manga completion fills all chapters and volumes for both explicit completed status and rating-without-status promotion", async () => {
  const manga = { id: 77, kind: "manga", episodes: 64, volumes: 8, watched: 10 };

  // 1. Explicit status = "completed"
  const explicitLog = harness({
    media: manga,
    library: { rows: [{ ...manga, status: "watching", watched: 10, volumesRead: 1, listEntryId: 901 }], syncedAt: Date.now() },
    initialRow: { id: 901, status: "CURRENT", score: null, progress: 10, progressVolumes: 1, notes: "", repeat: 0, startedAt: fuzzy("2025-01-05"), completedAt: null },
  });
  await explicitLog.loadQuickLogLibrary("1");
  const prev = explicitLog.getCachedQuickLogEntry("1", 77);
  const completed = await explicitLog.saveQuickLogEntry("1", 77, prev, { ...prev, status: "completed" }, false, 64);
  assert.equal(completed.status, "completed");
  assert.equal(completed.episodes, 64);
  assert.equal(explicitLog.requests[1].write.status, "COMPLETED");
  assert.equal(explicitLog.requests[1].write.progress, 64);
  assert.equal(explicitLog.requests[1].write.progressVolumes, 8);
  assert.equal(explicitLog.getCachedQuickLogLibrary("1")[0].watched, 64);
  assert.equal(explicitLog.getCachedQuickLogLibrary("1")[0].volumesRead, 8);

  // 2. Rating an unstarted/unlisted manga without status promotes to "completed" and fills chapters + volumes
  const ratedLog = harness({
    media: manga,
    library: { rows: [], syncedAt: Date.now() },
    initialRow: null,
  });
  await ratedLog.loadQuickLogLibrary("1");
  const promoted = await ratedLog.saveQuickLogEntry("1", 77, ratedLog.emptyQuickLogEntry, { ...ratedLog.emptyQuickLogEntry, score: 8.5 }, false, 0);
  assert.equal(promoted.status, "completed");
  assert.equal(promoted.episodes, 64);
  assert.equal(promoted.score, 8.5);
  assert.equal(ratedLog.requests[1].write.status, "COMPLETED");
  assert.equal(ratedLog.requests[1].write.score, 8.5);
  assert.equal(ratedLog.requests[1].write.progress, 64);
  assert.equal(ratedLog.requests[1].write.progressVolumes, 8);
  assert.equal(ratedLog.getCachedQuickLogLibrary("1")[0].watched, 64);
  assert.equal(ratedLog.getCachedQuickLogLibrary("1")[0].volumesRead, 8);

  // 3. Action queue optimistically sets episodes to anime.episodes when completing
  const shown = [];
  let resolveSave;
  const apply = queueHarness({
    getCachedQuickLogEntry: () => null,
    quickWatchStep: () => ({ next: "completed" }),
    saveQuickLogEntry: async (_userId, _mediaId, previous, next) => new Promise((resolve) => { resolveSave = () => resolve({ ...previous, ...next, episodes: 64 }); }),
    loadQuickLogEntry: async () => null,
  });
  const pending = apply({
    userId: "1",
    anime: manga,
    shown: { score: null, status: "watching", favorite: false, episodes: 10, following: false },
    change: "cycle",
    show: (entry) => shown.push(plain(entry)),
  });
  assert.deepEqual(shown, [{ score: null, status: "completed", favorite: false, episodes: 64, following: false }]);
  await Promise.resolve();
  resolveSave();
  await pending;
});

for (const kind of ["anime", "manga"]) test("cancelling an active repeat restores " + kind + " progress, dates and repeat count", async () => {
  const media = { ...title, kind, episodes: 0, volumes: kind === "manga" ? 4 : null };
  const log = harness({ media, initialRow: { id: 123, status: "COMPLETED", progress: 12, score: 8, repeat: 2,
    startedAt: fuzzy("2025-01-02"), completedAt: fuzzy("2025-04-07") } });
  const original = await log.loadQuickLogEditor("1", 42);
  assert.equal(original.watch.repeating, false);
  assert.equal(original.watch.sequence, 3);
  const active = await log.startQuickLogRewatch("1", 42);
  assert.equal(active.watch.repeating, true);
  assert.equal(active.entry.episodes, 0);
  const sessions = await log.loadQuickLogWatchSessions("1", 42);
  await assert.rejects(log.cancelQuickLogRewatch("1", 42, sessions[0]));
  const result = await log.cancelQuickLogRewatch("1", 42, sessions.at(-1));
  assert.equal(result.entry.episodes, 12);
  assert.equal(result.entry.score, 8);
  assert.equal(result.watch.repeating, false);
  assert.equal(result.watch.sequence, 3);
  assert.equal(result.watch.startDate, "2025-01-02");
  assert.equal(result.watch.endDate, "2025-04-07");
  assert.equal(result.sessions.length, 1);
  assert.equal(log.requests.at(-1).write.repeat, 2);
  if (kind === "manga") {
    assert.equal(log.requests[1].write.progressVolumes, 0);
    assert.equal(log.requests.at(-1).write.progressVolumes, 4);
  }
});

test("cancelling a repeat without local history does not explicitly erase dates", async () => {
  const log = harness({ initialRow: { id: 123, status: "REPEATING", progress: 3, score: 8, repeat: 0 } });
  const { sessions } = await log.loadQuickLogEditor("1", 42);
  await log.cancelQuickLogRewatch("1", 42, sessions.at(-1));
  assert.deepEqual(log.requests.at(-1).write, { status: "COMPLETED", progress: 12, repeat: 0 });
});

test("several taps save as one progress write, never moving progress back or past the last episode", async () => {
  const log = harness();
  await log.loadQuickLogEntry("1", 42);
  const jump = await log.logQuickLogProgressTo(title, 6);
  assert.equal(jump.entry.episodes, 6);
  assert.equal(await log.logQuickLogProgressTo(title, 4), null, "a count from a list that was behind does not undo episodes");
  const finished = await log.logQuickLogProgressTo(title, 99);
  assert.equal(finished.entry.episodes, 12);
  assert.equal(finished.entry.status, "completed");
  assert.deepEqual(log.requests.slice(0, 2), [{ read: true }, { write: { progress: 6 } }]);
  assert.equal(log.requests.length, 3);
  assert.equal(log.requests[2].write.progress, 12);
});
