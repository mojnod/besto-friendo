import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { jsxRuntime, loadModule, textsOf } from "./helpers/chart-mocks.mjs";

const data = loadModule("src/data/profile-library.ts", { "./media-words": loadModule("src/data/media-words.ts") });
const stats = loadModule("src/data/profile-stats.ts");
const anime = (id, status = "watching", extra = {}) => ({ id, title: `Anime ${String(id).padStart(4, "0")}`, status, score: null, watched: 3, episodes: 12, cover: `${id}.jpg`, ...extra });
const all = (node) => !node || typeof node !== "object" ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const named = (tree, label) => all(tree).find((node) => node.props?.accessibilityLabel === label);

function setup(library, overrides = {}, readRewatches = async () => new Set()) {
  const states = new Map(), routes = [], pending = [];
  let hooks, cursor, offset = 0;
  const window = { width: 400, height: 800 };
  const memo = (factory, deps) => { const index = cursor++; if (!hooks[index] || deps.some((value, i) => value !== hooks[index].deps[i])) hooks[index] = { value: factory(), deps }; return hooks[index].value; };
  const react = {
    memo: (component) => component,
    useDeferredValue: (value) => value,
    useState(initial) { const held = hooks, index = cursor++; if (!(index in held)) held[index] = typeof initial === "function" ? initial() : initial; return [held[index], (next) => { held[index] = typeof next === "function" ? next(held[index]) : next; }]; },
    useRef(initial) { const index = cursor++; return hooks[index] ??= { current: initial }; },
    useMemo: memo, useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect(effect, deps) { const held = hooks, index = cursor++; if (!held[index] || deps.some((value, i) => value !== held[index].deps[i])) pending.push(() => { held[index]?.cleanup?.(); held[index] = { deps, cleanup: effect() }; }); }, useSyncExternalStore: (_subscribe, get) => get(),
  };
  const { ProfileLibrary } = loadModule("src/components/profile-library.tsx", {
    react, "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", ScrollView: "ScrollView", Text: "Text", TextInput: "TextInput", Pressable: "Pressable", Keyboard: { dismiss() {} }, useWindowDimensions: () => window },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) },
    "expo-router": { router: { push: (route) => routes.push(route) } },
    "../data/profile-library": data, "../data/profile-stats": stats,
    "../data/rating-buckets": loadModule("src/data/rating-buckets.ts"),
    "../data/library-rewatches": { loadRewatchingTitles: readRewatches },
    "../design/rating-grid-window": loadModule("src/design/rating-grid-window.ts"),
    "../design/ui": { Icon: "Icon", useUI: () => ({ c: { accent: "gold", muted: "grey", text: "white" }, s: {} }) },
    "./cover-image": { CoverImage: "CoverImage" }, "./sheet-modal": { SheetModal: "SheetModal" },
    "./watch-diary": { WatchDiary: "WatchDiary" },
    "../data/media-words": loadModule("src/data/media-words.ts"), "./kind-switch": { KindSwitch: "KindSwitch" },
  });
  const props = {
    library, ownProfile: false, signedIn: false, error: "", active: true,
    offsets: { get: () => offset, subscribe: () => () => {} },
    scrollRef: { current: { getInnerViewRef: () => ({}) } }, viewportHeight: { current: 800 }, ...overrides,
  };
  function renderAt(key, component, input) {
    if (!states.has(key)) states.set(key, []);
    hooks = states.get(key); cursor = 0;
    return component(input);
  }
  function render() {
    const tree = renderAt("library", ProfileLibrary, props);
    const grid = all(tree).find((node) => node.props?.items);
    if (!grid) { while (pending.length) pending.shift()(); return { tree, items: [], posters: [] }; }
    const gridTree = renderAt("grid", grid.type, grid.props);
    gridTree.props.ref.current = { measureLayout: (_inner, callback) => callback(0, 300) };
    while (pending.length) pending.shift()();
    const posters = all(gridTree).filter((node) => node.props?.anime);
    return { tree, gridTree, items: grid.props.items, posters,
      poster: (index) => renderAt(`poster-${index}`, posters[index].type, posters[index].props) };
  }
  async function flush() { let rendered; for (let i = 0; i < 6; i++) { rendered = render(); await new Promise((resolve) => setImmediate(resolve)); } return rendered; }
  return { props, routes, window, render, flush, scroll: (value) => { offset = value; } };
}

test("library status counts include unrated titles and titles with no assigned status", () => {
  const library = [anime(1), anime(2, "completed", { score: 8.25 }), anime(3, "planned"), anime(4, "on_hold"), anime(5, "dropped"), anime(6, null)];
  assert.deepEqual({ ...data.profileLibraryCounts(library) }, { all: 6, watching: 1, completed: 1, planned: 1, on_hold: 1, dropped: 1, unassigned: 1, liked: 0 });
  for (const [key, id] of [["watching", 1], ["completed", 2], ["planned", 3], ["on_hold", 4], ["dropped", 5], ["unassigned", 6]]) {
    assert.deepEqual(Array.from(data.filterProfileLibrary(library, key, "", "Recently updated"), (item) => item.id), [id]);
  }
});

test("library search combines with status and sorting leaves the source order intact", () => {
  const library = [anime(1, "watching", { title: "Zulu", score: null }), anime(2, "completed", { title: "Alpha", score: 9.25 }), anime(3, "watching", { title: "Alpha Two", score: 8.5 })];
  assert.deepEqual(Array.from(data.filterProfileLibrary(library, "watching", " ALPHA ", "Title"), (item) => item.id), [3]);
  assert.deepEqual(Array.from(data.filterProfileLibrary(library, "all", "", "Rating"), (item) => item.id), [2, 3, 1]);
  assert.deepEqual(Array.from(data.filterProfileLibrary(library, "all", "", "Title"), (item) => item.id), [2, 3, 1]);
  assert.deepEqual(Array.from(data.filterProfileLibrary(library, "all", "", "Recently updated"), (item) => item.id), [1, 2, 3]);
  assert.deepEqual(library.map((item) => item.id), [1, 2, 3]);
  assert.equal(data.profileLibraryProgress(anime(1, "watching", { episodes: 0 })), "3 eps");
  assert.equal(data.profileLibraryProgress(anime(1)), "3/12 eps");
});

test("profile sections use watch-status order and keep unrated shows in their actual status", () => {
  const library = [anime(1, null), anime(2, "completed"), anime(3, "on_hold"), anime(4, "watching"), anime(5, "planned"), anime(6, "dropped"), anime(7, "completed", { score: 8 })];
  const sections = data.groupProfileLibrarySections(library);
  assert.deepEqual(Array.from(sections, (section) => section.key), ["watching", "planned", "completed", "on_hold", "dropped", "unassigned"]);
  assert.deepEqual(Array.from(sections.find((section) => section.key === "completed").items, (item) => item.id), [2, 7]);
  assert.equal(data.groupProfileLibrarySections([anime(1)]).length, 1, "empty status sections are omitted");
  assert.equal(library[0].id, 1, "grouping does not change the source order");
});

test("status headers collapse and reopen only their own posters and shrink the scroll extent", () => {
  const world = setup([anime(1), anime(2, "completed"), anime(3, "planned"), anime(4, "completed")]);
  let rendered = world.render();
  const initialHeight = rendered.gridTree.props.style.height;
  assert.equal(named(rendered.gridTree, "Completed, 2 titles").props.accessibilityState.expanded, true);
  named(rendered.gridTree, "Completed, 2 titles").props.onPress();
  rendered = world.render();
  assert.equal(named(rendered.gridTree, "Completed, 2 titles").props.accessibilityState.expanded, false);
  assert.equal(rendered.posters.some((node) => node.props.anime.status === "completed"), false);
  assert.ok(rendered.posters.some((node) => node.props.anime.status === "watching"));
  assert.ok(rendered.gridTree.props.style.height < initialHeight);
  named(rendered.gridTree, "Completed, 2 titles").props.onPress();
  rendered = world.render();
  assert.equal(rendered.posters.filter((node) => node.props.anime.status === "completed").length, 2);
  assert.equal(rendered.gridTree.props.style.height, initialHeight);
});

test("search and choosing a watch status reveal matches from folded sections", () => {
  const world = setup([anime(1), anime(2, "completed")]);
  let rendered = world.render();
  named(rendered.gridTree, "Completed, 1 titles").props.onPress();
  rendered = world.render();
  named(rendered.tree, "Search this library").props.onChangeText("0002");
  rendered = world.render();
  assert.equal(rendered.posters.length, 1);
  assert.equal(rendered.posters[0].props.anime.id, 2);
  named(rendered.tree, "Clear library search").props.onPress();
  rendered = world.render();
  named(rendered.gridTree, "Completed, 1 titles").props.onPress();
  rendered = world.render();
  named(rendered.tree, "Completed: 1 titles").props.onPress();
  rendered = world.render();
  assert.equal(rendered.posters.length, 1);
  assert.equal(named(rendered.gridTree, "Completed, 1 titles").props.accessibilityState.expanded, true);
});

test("only Watching, Dropped and On hold posters show episode numbers without repeating status labels", () => {
  for (const status of ["watching", "dropped", "on_hold", "completed", "planned", null]) {
    const world = setup([anime(1, status, { score: 8.75 })]);
    const poster = world.render().poster(0);
    const progress = ["watching", "dropped", "on_hold"].includes(status);
    assert.equal(textsOf(poster).includes("3/12 eps"), progress, String(status));
    assert.equal(poster.props.accessibilityLabel.includes("3/12 eps"), progress);
    assert.ok(textsOf(poster).includes("8.75"), "precise ratings remain visible");
    assert.equal(textsOf(poster).includes(data.profileLibraryStatus(status)), false, "section headers carry the visible status");
  }
});

test("visitors can filter, search, clear and sort the profile owner's full library", () => {
  const library = [anime(1), anime(2, "planned", { title: "Zeta" }), anime(3, "planned", { title: "Alpha", score: 8.75 }), anime(4, null)];
  const world = setup(library);
  let { tree, items } = world.render();
  assert.equal(items.length, 4);
  assert.equal(all(tree).find((node) => node.type === "SheetModal").props.visible, false);
  named(tree, "Library Filters").props.onPress();
  ({ tree, items } = world.render());
  assert.equal(all(tree).find((node) => node.type === "SheetModal").props.visible, true);
  assert.ok(named(tree, "No status: 1 titles"));
  named(tree, "Plan to watch: 2 titles").props.onPress();
  ({ tree, items } = world.render());
  assert.deepEqual(Array.from(items, (item) => item.id), [2, 3]);
  assert.equal(named(tree, "Plan to watch: 2 titles").props.accessibilityState.selected, true);
  named(tree, "Sort library by title").props.onPress();
  ({ tree, items } = world.render());
  assert.deepEqual(Array.from(items, (item) => item.id), [3, 2]);
  named(tree, "Done filtering library").props.onPress();
  ({ tree, items } = world.render());
  assert.equal(all(tree).find((node) => node.type === "SheetModal").props.visible, false);
  assert.equal(named(tree, "Library Filters").props.accessibilityState.selected, true);
  assert.match(textsOf(tree).join(" "), /Plan to watch.*Title/);
  named(tree, "Search this library").props.onChangeText("zeta");
  ({ tree, items } = world.render());
  assert.deepEqual(Array.from(items, (item) => item.id), [2]);
  named(tree, "Clear library search").props.onPress();
  assert.equal(world.render().items.length, 2);
  const again = world.render();
  assert.equal(named(again.tree, "Plan to watch: 2 titles").props.accessibilityState.selected, true, "rerenders retain the chosen status");
});

test("the combined menu retains selections on reopen and Reset clears status and sort together", () => {
  const world = setup([anime(1), anime(2, "completed")]);
  let { tree } = world.render();
  named(tree, "Library Filters").props.onPress();
  ({ tree } = world.render());
  named(tree, "Completed: 1 titles").props.onPress();
  named(tree, "Sort library by rating").props.onPress();
  ({ tree } = world.render());
  named(tree, "Done filtering library").props.onPress();
  ({ tree } = world.render());
  named(tree, "Library Filters").props.onPress();
  ({ tree } = world.render());
  assert.equal(named(tree, "Completed: 1 titles").props.accessibilityState.selected, true);
  assert.equal(named(tree, "Sort library by rating").props.accessibilityState.selected, true);
  named(tree, "Reset library filters").props.onPress();
  const reset = world.render();
  assert.equal(reset.items.length, 2);
  assert.equal(named(reset.tree, "All: 2 titles").props.accessibilityState.selected, true);
  assert.equal(named(reset.tree, "Sort library by recently updated").props.accessibilityState.selected, true);
  assert.equal(named(reset.tree, "Library Filters").props.accessibilityState.selected, false);
});

test("posters show progress, precise ratings and status, and open the title without editing a library", () => {
  const world = setup([anime(5, "on_hold", { score: 8.75 })]);
  const rendered = world.render(), poster = rendered.poster(0);
  assert.equal(poster.props.accessibilityLabel, "Anime 0005, On hold, 3/12 eps, rated 8.75");
  assert.ok(textsOf(poster).includes("8.75"));
  assert.ok(textsOf(poster).includes("3/12 eps"));
  poster.props.onPress();
  assert.equal(world.routes[0].pathname, "/anime/[id]");
  assert.equal(world.routes[0].params.id, "5");
});

test("only the signed-in owner can switch their Library to the private Diary", () => {
  const world = setup([anime(1)], { ownProfile: true, signedIn: true, userId: "me", refreshKey: 3 });
  let { tree } = world.render();
  assert.equal(named(tree, "Library view").props.accessibilityState.selected, true);
  named(tree, "Diary view").props.onPress();
  ({ tree } = world.render());
  const diary = all(tree).find((node) => node.type === "WatchDiary");
  assert.equal(diary.props.userId, "me");
  assert.equal(diary.props.refreshKey, 3);
  assert.equal(diary.props.active, true);
  assert.equal(named(tree, "Library Filters"), undefined);
  named(tree, "Library view").props.onPress();
  assert.equal(world.render().items.length, 1);
  for (const overrides of [{ userId: "someone", ownProfile: false, signedIn: true }, { userId: "me", ownProfile: true, signedIn: false }]) {
    const hidden = setup([anime(1)], overrides).render().tree;
    assert.equal(named(hidden, "Diary view"), undefined);
    assert.equal(all(hidden).some((node) => node.type === "WatchDiary"), false);
  }
});

test("rewatch badges use one batched lookup and appear only on currently watching posters", async () => {
  const reads = [];
  let rewatching = new Set([1, 2]);
  const world = setup([anime(1, "watching", { score: 8.75 }), anime(2, "completed"), anime(3, "planned"), anime(4, "watching")],
    { ownProfile: true, signedIn: true, userId: "me" }, async (userId, ids) => { reads.push({ userId, ids: [...ids] }); return rewatching; });
  let rendered = await world.flush();
  assert.deepEqual(reads, [{ userId: "me", ids: [1, 4] }]);
  const index = rendered.posters.findIndex((node) => node.props.anime.id === 1);
  const poster = rendered.poster(index);
  assert.match(poster.props.accessibilityLabel, /Rewatching, 3\/12 eps, rated 8.75/);
  assert.ok(all(poster).some((node) => node.type === "Icon" && node.props.name === "refresh-outline"));
  assert.equal(rendered.posters.find((node) => node.props.anime.id === 2).props.rewatching, false);
  assert.equal(rendered.posters.find((node) => node.props.anime.id === 4).props.rewatching, false);
  rewatching = new Set(); world.props.refreshKey = 1;
  rendered = await world.flush();
  assert.equal(rendered.posters.some((node) => node.props.rewatching), false, "a cancelled rewatch loses its marker on refresh");
});

test("late rewatch lookups cannot mark another profile and failed lookups keep its library usable", async () => {
  let oldResolve;
  const world = setup([anime(1)], { userId: "old-profile" }, (userId) => userId === "old-profile"
    ? new Promise((resolve) => { oldResolve = resolve; }) : Promise.reject(new Error("offline")));
  await world.flush();
  world.props.userId = "new-profile";
  await world.flush(); oldResolve(new Set([1]));
  const rendered = await world.flush();
  assert.equal(rendered.items.length, 1);
  assert.equal(rendered.posters[0].props.rewatching, false);
  assert.ok(named(rendered.tree, "Search this library"));
});

test("large profile libraries mount nearby rows, reach the final title and release inactive posters", () => {
  const world = setup(Array.from({ length: 3000 }, (_, i) => anime(i + 1)));
  const first = world.render();
  assert.ok(first.posters.length > 0 && first.posters.length < 100);
  assert.equal(first.posters[0].props.width, 84, "four posters fit the phone content width");
  world.scroll(20_000);
  const middle = world.render();
  assert.ok(middle.posters.length > 0 && middle.posters.length < 100);
  assert.notEqual(middle.posters[0].props.anime.id, first.posters[0].props.anime.id);
  world.scroll(300 + middle.gridTree.props.style.height - 800);
  assert.ok(world.render().posters.some((node) => node.props.anime.id === 3000));
  world.props.active = false;
  assert.equal(world.render().posters.length, 0);
});

test("large mixed-status libraries window all sections and can reach the last section", () => {
  const statuses = ["watching", "planned", "completed", "on_hold", "dropped", null];
  const world = setup(Array.from({ length: 6000 }, (_, i) => anime(i + 1, statuses[i % statuses.length])));
  let rendered = world.render();
  assert.ok(rendered.posters.length > 0 && rendered.posters.length < 100);
  assert.ok(named(rendered.gridTree, "No watch status, 1000 titles"));
  world.scroll(300 + rendered.gridTree.props.style.height - 800);
  rendered = world.render();
  assert.ok(rendered.posters.some((node) => node.props.anime.id === 6000));
  assert.ok(rendered.posters.length < 100);
});

test("empty, failed and signed-out own libraries have distinct messages", () => {
  assert.ok(textsOf(setup([]).render().tree).includes("No anime in this library yet."));
  const failed = setup([], { error: "Library could not be loaded. Pull down to try again." }).render().tree;
  assert.ok(all(failed).some((node) => node.props?.accessibilityRole === "alert"));
  assert.equal(textsOf(failed).includes("No anime in this library yet."), false);
  assert.ok(textsOf(setup([], { ownProfile: true }).render().tree).includes("Sign in to see your library."));
  const world = setup([anime(1)]);
  named(world.render().tree, "Completed: 0 titles").props.onPress();
  assert.ok(textsOf(world.render().tree).includes("No titles with this watch status yet."));
});

test("a profile's Liked filter counts and shows hearted titles across statuses", () => {
  const library = [anime(1, "completed", { favorite: true }), anime(2, "watching", { favorite: true }), anime(3, "completed")];
  assert.equal(data.profileLibraryCounts(library).liked, 2);
  assert.deepEqual(Array.from(data.filterProfileLibrary(library, "liked", "", "Title"), (item) => item.id), [1, 2]);
  assert.deepEqual(Array.from(data.filterProfileLibrary(library, "liked", "0002", "Title"), (item) => item.id), [2]);
});
