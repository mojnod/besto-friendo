import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { jsxRuntime, loadModule, reactMock, transpile } from "./helpers/chart-mocks.mjs";
import { setImmediate as settle } from "node:timers/promises";

test("ranked rows and cards send personal or title scores to the shared poster opener", () => {
  const calls = [];
  let width = 800;
  const grid = loadModule("src/components/app-ui.tsx", {
    react: reactMock, "react/jsx-runtime": jsxRuntime, "react-native": { useWindowDimensions: () => ({ width }) },
  });
  const { RankedList } = loadModule("src/components/explore-lists.tsx", {
    react: reactMock, "react/jsx-runtime": jsxRuntime,
    "react-native-reanimated": { default: { FlatList: "FlatList" } },
    "./app-ui": grid,
    "./poster-quick-actions": { usePosterQuickAction: () => (...args) => calls.push(args) },
  });
  const item = { id: 1, score: 6, community: 8 };
  for (const view of ["List", "Cards"]) {
    const list = RankedList({ items: [item], view, personalRatings: view === "List" ? new Map([[1, 9]]) : undefined });
    assert.equal(list.props.numColumns, view === "Cards" ? 4 : 1);
    list.props.renderItem({ item, index: 0 }).props.onHold(item);
  }
  assert.deepEqual(calls, [[item, 9], [item, 6]]);
  for (const [size, expected] of [[320, 2], [600, 3], [800, 4], [390, 2]]) {
    width = size;
    const list = RankedList({ items: [item], view: "Cards" });
    assert.equal(list.props.numColumns, expected);
    const card = list.props.renderItem({ item, index: 0 });
    const remaining = width - 40 - card.props.posterWidth * expected - grid.POSTER_GRID_GAP * (expected - 1);
    assert.ok(remaining >= 0 && remaining < expected);
  }
});

// Keep provider state across opens and mount a fresh sheet for each selection key.
function harness({ member = "1", fresh = null } = {}) {
  let slots, index, key, cleanup;
  const provider = [], requests = [], saves = [], paths = [];
  const react = {
    ...reactMock,
    createContext: () => ({ Provider: "Provider" }),
    useState(initial) {
      const i = index++, state = slots;
      if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
      return [state[i], (next) => { state[i] = typeof next === "function" ? next(state[i]) : next; }];
    },
    useRef(initial) { return slots[index++] ??= { current: initial }; },
    useEffect(effect) { if (!cleanup) cleanup = effect(); },
  };
  const modules = {
    react, "react/jsx-runtime": jsxRuntime,
    "expo-router": { router: { push: (route) => paths.push(route.pathname) } },
    "../data/app-data": { useNoticeActions: () => ({ showNotice() {} }) },
    "../data/quick-log": {
      getActiveQuickLogUserId: () => member, quickLogSession: async () => member,
      getCachedQuickLogEntry: () => null, getFreshQuickLogEntry: () => fresh,
      loadQuickLogEntry: (_, id, { signal }) => new Promise((resolve) => requests.push({ id, signal, resolve })),
      REMOVE_FROM_LIBRARY: { status: null, score: null },
    },
    "../data/review-prompt": { noteRatingSaved() {} },
    "../data/entry-action-queue": { createEntryActionQueue: () => async (action) => {
      saves.push(action);
      return action.change;
    } },
  };
  const exports = {};
  vm.runInNewContext(transpile("src/components/poster-quick-actions.tsx"), {
    exports, AbortController, require: (name) => modules[name] ?? {},
  });
  function root() {
    index = 0;
    slots = provider;
    return exports.PosterQuickActionsProvider({}).props;
  }
  let child;
  function sheet() {
    const element = root().children[1];
    if (key !== element?.key) {
      cleanup?.();
      cleanup = undefined;
      key = element?.key;
      child = [];
    }
    index = 0;
    slots = child;
    return element?.type(element.props).props;
  }
  return { open: root().value, sheet, requests, saves, paths };
}

test("fresh scores win over defaults, predicted ratings and removal use the same queue", () => {
  const { open, sheet, saves } = harness({ fresh: { score: 5 } });
  open({ id: 1 }, 9);
  assert.equal(sheet().score, 5);
  sheet().onSaveRating({ score: 8, ratingSource: "predicted" });
  assert.equal(saves[0].ratingSource, "predicted");
  assert.equal(saves[0].change.score, 8);
  open({ id: 2 });
  saves[0].show({ score: 8 });
  assert.equal(sheet().entry.score, 5);
  sheet().onRemove();
  assert.equal(sheet(), undefined);
  assert.equal(saves[1].change.status, null);
});

test("switching posters cancels pending loads and a late score cannot replace a slider edit", async () => {
  const { open, sheet, requests } = harness();
  open({ id: 1 }, 9);
  assert.equal(sheet().score, 9);
  await settle();
  open({ id: 2 });
  assert.equal(sheet().score, 7);
  assert.equal(requests[0].signal.aborted, true);
  sheet().onScoreChange(4);
  await settle();
  requests[1].resolve({ score: 6 });
  requests[0].resolve({ score: 8 });
  await settle();
  assert.equal(sheet().score, 4);
  assert.equal(sheet().entry.score, 6);
  assert.equal(sheet().loading, false);
});

test("a signed-out action opens Quick Log without saving", async () => {
  const { open, sheet, paths, saves } = harness({ member: null });
  open({ id: 1 });
  assert.equal(sheet().loading, true);
  await settle();
  sheet().onToggleLike();
  assert.deepEqual(paths, ["/quick-log"]);
  assert.equal(saves.length, 0);
});
