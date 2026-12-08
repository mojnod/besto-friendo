import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime, textsOf } from "./helpers/chart-mocks.mjs";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";

const data = loadModule("src/data/watch-diary.ts");
const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const row = (id, month = data.diaryMonth()) => ({ id: String(id), animeId: id, title: `Anime ${id}`, cover: `${id}.jpg`, day: `${month}-12`, at: `${month}-12T10:00:00Z`, kind: "rated", label: "Rated", to: 8.75 });

function setup({ active = true, cache = loadKeyedCache({}).createKeyedCache({ name: "diary-test", version: 1, ttlMs: 120_000, maxEntries: 12 }) } = {}) {
  const state = [], effects = [], requests = [], routes = [];
  const props = { userId: "me", active, refreshKey: 0 };
  let cursor = 0, dirty = false, tree;
  const slot = (make) => { const index = cursor++; return state[index] ??= make(); };
  const react = {
    useState(initial) { const cell = slot(() => ({ value: typeof initial === "function" ? initial() : initial })); return [cell.value, (next) => { const value = typeof next === "function" ? next(cell.value) : next; if (!Object.is(value, cell.value)) { cell.value = value; dirty = true; } }]; },
    useMemo(factory, deps) { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, i) => dep !== cell.deps[i])) { cell.deps = deps; cell.value = factory(); } return cell.value; },
    useRef(initial) { return slot(() => ({ current: initial })); },
    useEffect(effect, deps) { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, i) => dep !== cell.deps[i])) effects.push(() => { cell.cleanup?.(); cell.deps = deps; cell.cleanup = effect(); }); },
  };
  const module = loadModule("src/components/watch-diary.tsx", {
    react, "react/jsx-runtime": jsxRuntime, "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "expo-router": { router: { push: (route) => routes.push(route) } },
    "../data/watch-diary": { ...data, loadWatchDiary: (userId, month) => { const request = { userId, month, ...deferred() }; requests.push(request); return request.promise; } },
    "../data/watch-diary-cache": { watchDiaryCache: cache, watchDiaryKey: (userId, month) => `${userId}:${month}` },
    "../data/rating-buckets": loadModule("src/data/rating-buckets.ts"),
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), Icon: "Icon" },
    "./cover-image": { CoverImage: "CoverImage" }, "./loading-spinner": { LoadingSpinner: "LoadingSpinner" },
    "./diary-entry-sheet": { DiaryEntrySheet: "DiaryEntrySheet" },
  });
  function render() { do { cursor = 0; dirty = false; effects.length = 0; tree = module.WatchDiary(props); } while (dirty); effects.splice(0).forEach((effect) => effect()); return tree; }
  async function flush() { for (let i = 0; i < 5; i++) { render(); await new Promise((resolve) => setImmediate(resolve)); } return tree; }
  const button = (label) => nodes(tree).find((node) => node.props?.accessibilityLabel === label);
  const rows = () => nodes(tree).filter((node) => node.props?.entry);
  return { props, requests, routes, cache, render, flush, button, rows, unmount: () => state.forEach((cell) => cell.cleanup?.()), tree: () => tree };
}

test("diary loads lazily, groups activity, opens titles and bounds the number of mounted rows", async () => {
  const ui = setup({ active: false }); await ui.flush();
  assert.equal(textsOf(ui.tree()).includes("Only you can see your diary."), false);
  assert.equal(ui.requests.length, 0);
  ui.props.active = true; await ui.flush();
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.button("Next diary month").props.disabled, true);
  ui.requests[0].resolve(Array.from({ length: 31 }, (_, i) => row(i + 1))); await ui.flush();
  assert.equal(ui.rows().length, 30);
  const first = ui.rows()[0];
  const rendered = first.type(first.props);
  assert.ok(textsOf(rendered).includes("8.75"));
  rendered.props.onPress();
  assert.equal(ui.routes[0].pathname, "/anime/[id]");
  // The ⋯ button (and a long press) opens the entry's options sheet for that card.
  nodes(rendered).find((node) => node.props?.accessibilityLabel === "Edit Anime 1 diary entry").props.onPress(); ui.render();
  assert.equal(nodes(ui.tree()).find((node) => node.type === "DiaryEntrySheet").props.card.animeId, 1);
  assert.equal(ui.routes[0].params.id, "1");
  ui.button("Show more diary activity").props.onPress(); ui.render();
  assert.equal(ui.rows().length, 31);
  assert.equal(ui.button("Show more diary activity"), undefined);
});

test("switching months ignores a late response from the previous month", async () => {
  const ui = setup(); await ui.flush();
  ui.button("Previous diary month").props.onPress(); await ui.flush();
  assert.equal(ui.requests.length, 2);
  assert.equal(ui.requests[1].month, data.shiftDiaryMonth(ui.requests[0].month, -1));
  ui.requests[1].resolve([row(2, ui.requests[1].month)]); await ui.flush();
  assert.equal(ui.rows()[0].props.entry.animeId, 2);
  ui.requests[0].resolve([row(1)]); await ui.flush();
  assert.equal(ui.rows()[0].props.entry.animeId, 2);
  ui.button("Go to current diary month").props.onPress(); await ui.flush();
  assert.equal(ui.rows()[0].props.entry.animeId, 1, "the late response was cached for its own month");
  assert.equal(ui.requests.length, 2, "returning to a held month needs no additional request");
});

test("a show has one poster per day and pagination never splits its combined activity", async () => {
  const ui = setup(); await ui.flush();
  const month = data.diaryMonth();
  const episodes = Array.from({ length: 35 }, (_, i) => ({ ...row(1), id: `episode-${i}`, kind: "episode", label: `Watched episode ${i + 1}`, episodeFrom: i + 1, to: i + 1, at: `${month}-12T12:${String(i).padStart(2, "0")}:00Z` }));
  ui.requests[0].resolve([...episodes.slice(0, 15), ...Array.from({ length: 30 }, (_, i) => row(i + 2)), ...episodes.slice(15),
    { ...row(1), id: "rated", kind: "rating", label: "Changed rating", from: 8.75, to: 9.25, at: `${month}-12T13:00:00Z` }]);
  await ui.flush();
  assert.equal(ui.rows().length, 30);
  assert.equal(ui.rows().filter((node) => node.props.entry.animeId === 1).length, 1);
  const first = ui.rows()[0];
  const rendered = first.type(first.props);
  assert.equal(nodes(rendered).filter((node) => node.type === "CoverImage").length, 1);
  assert.ok(textsOf(rendered).includes("Watched episodes 1–35"));
  assert.ok(textsOf(rendered).includes("8.75 → 9.25"));
  assert.ok(textsOf(ui.tree()).includes("31 entries this month"));
  ui.button("Show more diary activity").props.onPress(); ui.render();
  assert.equal(ui.rows().length, 31);
  assert.equal(ui.button("Show more diary activity"), undefined);
});

test("a failure has retry, an empty month has guidance, and an explicit refresh reloads the diary", async () => {
  const ui = setup(); await ui.flush();
  ui.requests[0].reject(new Error("offline")); await ui.flush();
  assert.ok(textsOf(ui.tree()).includes("Could not load your diary."));
  assert.equal(textsOf(ui.tree()).includes("No activity this month"), false);
  ui.button("Retry loading diary").props.onPress(); await ui.flush();
  ui.requests[1].resolve([]); await ui.flush();
  assert.ok(textsOf(ui.tree()).includes("No activity this month"));
  ui.cache.invalidateAll(); ui.props.refreshKey++; await ui.flush();
  assert.equal(ui.requests.length, 3);
});

test("returning to a fresh diary keeps its rows and pagination without another request", async () => {
  const ui = setup(); await ui.flush();
  ui.requests[0].resolve(Array.from({ length: 31 }, (_, i) => row(i + 1))); await ui.flush();
  ui.button("Show more diary activity").props.onPress(); await ui.flush();
  ui.props.active = false; await ui.flush();
  ui.props.active = true; ui.props.refreshKey++; await ui.flush();
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.rows().length, 31);
  assert.equal(nodes(ui.tree()).some((node) => node.type === "LoadingSpinner"), false);

  ui.unmount();
  const mounted = setup({ cache: ui.cache });
  mounted.render();
  assert.equal(mounted.rows().length, 30, "cached cards render even before the effect runs");
  await mounted.flush();
  assert.equal(mounted.requests.length, 0, "Library/Diary remount shares the same month cache");
});

test("leaving while loading shares the request and keeps its result for returning", async () => {
  const ui = setup(); await ui.flush();
  ui.props.active = false; await ui.flush(); ui.unmount();
  const mounted = setup({ cache: ui.cache }); await mounted.flush();
  assert.equal(mounted.requests.length, 0);
  ui.requests[0].resolve([row(4)]); await mounted.flush();
  assert.equal(mounted.rows()[0].props.entry.animeId, 4);
});

test("refreshing a stale month keeps its cards even if the background refresh fails", async () => {
  const ui = setup(); await ui.flush();
  ui.requests[0].resolve([row(1)]); await ui.flush();
  ui.cache.invalidateAll(); ui.props.refreshKey++; await ui.flush();
  assert.equal(ui.requests.length, 2);
  assert.equal(ui.rows()[0].props.entry.animeId, 1);
  assert.equal(nodes(ui.tree()).some((node) => node.type === "LoadingSpinner"), false);
  ui.requests[1].reject(new Error("offline")); await ui.flush();
  assert.equal(ui.rows()[0].props.entry.animeId, 1);
  assert.equal(textsOf(ui.tree()).includes("Could not load your diary."), false);
});

test("switching accounts cannot display the previous owner's diary", async () => {
  const ui = setup(); await ui.flush();
  ui.props.userId = "new-owner"; await ui.flush();
  ui.requests[0].resolve([row(1)]); await ui.flush();
  assert.equal(ui.rows().length, 0);
  assert.equal(ui.requests[1].userId, "new-owner");
  ui.requests[1].resolve([row(2)]); await ui.flush();
  assert.equal(ui.rows()[0].props.entry.animeId, 2);
});
