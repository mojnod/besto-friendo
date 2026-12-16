import { LibraryControls } from "./helpers/library-controls.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadModule, reactMock } from "./helpers/chart-mocks.mjs";

const compile = (path) => ts.transpileModule(fs.readFileSync(path, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const layout = {}, sections = {};
vm.runInNewContext(compile("src/data/library-layout.ts"), { exports: layout });
const words = loadModule("src/data/media-words.ts");
vm.runInNewContext(compile("src/data/library-sections.ts"), { exports: sections, require: (name) => name === "./media-words" ? words : layout, Set });
const jsx = (type, props) => ({ type, props });
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (node.type === LibraryControls) return nodes(LibraryControls(node.props));
  return [node, ...nodes(node.props?.children)];
}

function screen(width = 375, options = {}) {
  const state = [], persisted = [], opened = [], folded = [], pushed = [];
  let index = 0, signedInSeeded = false, savedSeeded = false, focusHandlers = [], scrollToTop;
  let initialStatus = options.status;
  let density = options.columns ?? 3;
  const slot = (create) => { const at = index++; return state[at] ?? (state[at] = create()); };
  const react = {
    memo: (fn) => fn, useMemo: (fn) => fn(), useCallback: (fn) => fn,
    useDeferredValue: (value) => value, useEffect: () => {}, useRef: (value) => slot(() => ({ current: value })),
    useState: (initial) => {
      const cell = slot(() => {
        let value = typeof initial === "function" ? initial() : initial;
        // Resolve the session and its saved library without making network requests.
        if (Array.isArray(value) && !savedSeeded) { value = options.signedIn ? anime : []; savedSeeded = true; }
        if (value === null && !signedInSeeded) { value = options.loading ? null : options.signedIn ?? false; signedInSeeded = true; }
        return { value };
      });
      return [cell.value, (next) => { cell.value = typeof next === "function" ? next(cell.value) : next; }];
    },
  };
  const anime = options.titles ?? Array.from({ length: 23 }, (_, id) => ({ id, title: `Show ${id}`, status: "planned", watched: 0, episodes: 12, score: null }));
  const native = Object.fromEntries(["View", "Text", "Pressable", "TextInput", "ScrollView", "SectionList"].map((name) => [name, name]));
  const modules = {
    "./library-controls": { LibraryControls },
    react, "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { ...native, useWindowDimensions: () => ({ width }), Platform: { OS: "android" } },
    "react-native-reanimated": { __esModule: true, default: { createAnimatedComponent: (component) => component, View: "Reanimated.View" }, useAnimatedStyle: (worklet) => worklet() },
    "react-native-gesture-handler": { GestureDetector: "GestureDetector", Gesture: { Native: () => ({}), Simultaneous: (...gestures) => gestures } },
    "../data/use-tab-analytics": { useTabAnalytics() {}, useCompatibilityView() {} },
    "expo-router": { router: { push: (route) => pushed.push(route), back: () => {} }, useFocusEffect: (fn) => { focusHandlers.push(fn); }, useIsFocused: () => options.focused ?? true },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 24, bottom: options.bottomInset ?? 24 }) },
    "../data/app-data": { useLibraryData: () => ({ library: anime, updateQuickLog: () => {} }), useNoticeActions: () => ({ showNotice: () => {} }) },
    "../data/use-page-preference": { usePagePreference: (key) => react.useState(key === "librarySort" ? options.sort ?? "Recent" : key === "libraryKind" ? options.kind ?? "anime" : key === "librarySeries" ? options.series ?? false : options.showScores ?? true) },
    "../data/series": { useSeriesRelations: () => new Map(), seriesKeys: () => new Map(), groupSeries: (items) => items.map((lead) => ({ key: String(lead.id), lead, seasons: [lead], score: lead.score })) },
    "./series-sheet": { SeriesSheet: "SeriesSheet" },
    "../data/library-layout": layout, "../data/library-sections": sections,
    "../data/library-preferences": { defaultLibraryPreferences: { showRatings: true }, loadLibraryColumns: async () => density, loadLibraryPreferences: async () => ({ showRatings: true }), quickLogSession: async () => null, saveLibraryColumns: (value) => persisted.push(value), saveCollapsedSections: (titles) => folded.push(titles) },
    "./app-ui": { ...loadModule("src/components/app-ui.tsx", { react: reactMock, "react-native": { useWindowDimensions: () => ({ width }) } }), FilterButton: "FilterButton", FilterMenu: "FilterMenu" },
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: options.colors ?? {}, s: {} }), Icon: "Icon" },
    "./poster-quick-actions": { usePosterQuickAction: () => (title) => opened.push(title.id) },
    "../data/quick-log": { quickLogSession: () => options.loading ? new Promise(() => {}) : Promise.resolve(null) },
    "../data/aired-episodes": { notYetAired: () => false },
    "./main-tab-bar": { MAIN_TAB_BAR_HEIGHT: 54 },
    "../data/media-words": words, "./kind-switch": { KindSwitch: "KindSwitch" },
    "./scroll-floating": { ScrollFloating: "ScrollFloating", BackToTop: "BackToTop" },
    "./library-fast-scroll": { LibraryFastScroll: "LibraryFastScroll" },
    "./progress-taps": { useProgressTaps: () => ({ tap: () => undefined, progressOf: (anime) => anime.watched, counted: (anime) => anime.watched, saving: () => false }), progressNotice: () => "" },
    "./hold-repeat": { useHoldRepeat: () => ({}) },
    "./home-skeletons": { PosterGridSkeleton: "PosterGridSkeleton" },
    "../design/motion": { useReducedMotion: () => false },
    "../design/scroll-chrome": { useChromeScroll: () => "chrome-scroll", useRegisterScrollToTop: (handler) => { scrollToTop = handler; }, useScrollChromeActions: () => ({ navigationProgress: { value: options.navHidden ?? 0 } }) },
  };
  const exports = {};
  vm.runInNewContext(compile("src/components/library-grid.tsx"), { exports, Set, Map, require: (name) => modules[name] ?? {} });
  const render = () => { index = 0; focusHandlers = []; return exports.LibraryGrid({ initialStatus }); };
  return { render, resize: (next) => { width = next; }, persisted, opened, folded, pushed, scrollToTop: (animated = true) => scrollToTop(animated), setStatus: (value) => { initialStatus = value; }, setDensity: (value) => { density = value; }, focus: async () => { focusHandlers.forEach(fn => fn()); await new Promise((resolve) => setImmediate(resolve)); }, list: (tree) => nodes(tree).find((node) => node.type === "SectionList") };
}

test("cold Library uses the poster grid’s density and keeps its shimmer idle offscreen", async () => {
  const s = screen(375, { columns: 5, loading: true, focused: false });
  assert.equal(s.list(s.render()).props.ListEmptyComponent.props.columns, 4);
  await s.focus();
  const skeleton = s.list(s.render()).props.ListEmptyComponent;
  assert.equal(skeleton.type, "PosterGridSkeleton");
  assert.equal(skeleton.props.columns, 5);
  assert.equal(skeleton.props.aspectRatio, 0.72);
  assert.equal(skeleton.props.active, false);
});

test("density lives in Settings and only changes when Library regains focus", async () => {
  const s = screen(375, { columns: 5 });
  let tree = s.render();
  assert.equal(s.list(tree).props.onScroll, "chrome-scroll", "Library drives the shared navigation while scrolling");
  assert.equal(s.list(tree).props.scrollEventThrottle, 16);
  assert.ok(nodes(tree).every((node) => node.type !== "GestureDetector"));
  assert.ok(nodes(tree).every((node) => !node.props?.accessibilityLabel?.includes("posters per row")));
  await s.focus(); tree = s.render();
  assert.equal(s.list(tree).props.sections[0].data[0].anime.length, 5);
  s.setDensity(2);
  for (let n = 0; n < 3; n++) assert.equal(s.list(s.render()).props.sections[0].data[0].anime.length, 5);
  await s.focus(); tree = s.render();
  assert.equal(s.list(tree).props.sections[0].data[0].anime.length, 2);
  assert.deepEqual(s.persisted, []);
});

test("the saved Library sort drives the first list and the sort control can still change it", () => {
  const s = screen(375, { sort: "Title", titles: [
    { id: 1, title: "Zulu", status: "planned", score: 9 },
    { id: 2, title: "Alpha", status: "planned", score: 3 },
    { id: 3, title: "Middle", status: "planned", score: 6 },
  ] });
  const titles = (tree) => Array.from(s.list(tree).props.sections[0].data.flatMap((row) => row.anime), (anime) => anime.title);
  let tree = s.render();
  assert.deepEqual(titles(tree), ["Alpha", "Middle", "Zulu"]);
  nodes(tree).find((node) => node.type === "FilterButton").props.onPress();
  tree = s.render();
  const menu = nodes(tree).find((node) => node.type === "FilterMenu" && node.props.label === "Sort");
  assert.equal(menu.props.value, "Title");
  menu.props.onChange("Rating");
  assert.deepEqual(titles(s.render()), ["Zulu", "Middle", "Alpha"]);
});

test("poster rows fit small phones and landscape at every saved density and retain title actions", async () => {
  for (const width of [320, 375, 844]) {
    const s = screen(width);
    s.render();
    for (const count of [2, 3, 4, 5]) {
      s.setDensity(count); await s.focus();
      const list = s.list(s.render());
      const row = list.props.renderItem({ item: list.props.sections[0].data[0] });
      const posters = nodes(row).filter((node) => typeof node.type === "function");
      const expected = width === 844 ? [4, 6, 9, 11][count - 2] : count;
      assert.equal(posters.length, expected);
      const used = posters[0].props.width * expected + (expected - 1) * 8;
      assert.ok(used <= width - 40 && used > width - 40 - expected);
      assert.ok(posters[0].props.width >= 48);
      posters[0].props.onTap(posters[0].props.anime);
    }
    assert.deepEqual(s.opened, [0, 0, 0, 0]);
  }
});

test("status sections still collapse and the add button opens search outside selection mode", () => {
  const s = screen(375, { signedIn: true });
  let tree = s.render();
  assert.ok(nodes(tree).every((node) => node.type !== "LinearGradient"));
  let list = s.list(tree);
  const header = list.props.renderSectionHeader({ section: list.props.sections[0] });
  nodes(header).find((node) => node.type === "Pressable").props.onPress();
  tree = s.render(); list = s.list(tree);
  assert.equal(list.props.sections[0].count, 23);
  assert.equal(list.props.sections[0].data.length, 0);
  assert.deepEqual(Array.from(s.folded[0]), ["Plan to Watch"]);
  assert.equal(list.props.contentContainerStyle.paddingBottom, 174);
  const add = nodes(tree).find((node) => node.props?.accessibilityLabel === "Add anime to your library");
  add.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(s.pushed)), [{ pathname: "/search", params: { focus: "1", mode: "library" } }]);
  nodes(tree).find((node) => node.props?.accessibilityLabel === "Select titles to change them together").props.onPress();
  tree = s.render();
  assert.ok(nodes(tree).every((node) => node.props?.accessibilityLabel !== "Add anime to your library"));
});

test("Library has no back button and its smaller add and selection controls clear the navbar", () => {
  for (const bottomInset of [0, 24, 34]) {
    const s = screen(375, { signedIn: true, bottomInset });
    let tree = s.render();
    assert.ok(nodes(tree).every(node => node.props?.accessibilityLabel !== "Back"));
    const add = nodes(tree).find(node => node.props?.accessibilityLabel === "Add anime to your library");
    const style = add.props.style({});
    assert.equal(style.width, 48);assert.equal(style.height, 48);
    assert.ok(nodes(tree).some(node => node.type === "ScrollFloating"), "Add uses the shared fade and navbar clearance");
    assert.equal(nodes(tree).find(node => node.type === "BackToTop").props.bottom, 76, "Back to top clears Add");
    assert.ok(s.list(tree).props.contentContainerStyle.paddingBottom > 54 + bottomInset + 16 + style.height);
    nodes(tree).find(node => node.props?.accessibilityLabel === "Select titles to change them together").props.onPress();
    tree = s.render();
    const dock = nodes(tree).find(node => typeof node.type === "function" && node.type.name === "BulkDock");
    assert.equal(dock.props.children.props.count, 0, "the bulk actions sit in the dock");
    const lift = (rendered) => { const style = nodes(rendered).find(node => node.type === "Reanimated.View" && node.props.pointerEvents === "box-none").props.style; return style[0].bottom - style[1].transform[0].translateY; };
    assert.equal(lift(dock.type(dock.props)), 54 + bottomInset, "bulk actions stay above the navbar");
    assert.ok(nodes(tree).some(node => node.props?.accessibilityLabel === "Stop selecting"));
  }
});

test("Library's bulk actions drop with the navbar when scrolling hides it", () => {
  for (const bottomInset of [0, 24, 34]) {
    const s = screen(375, { signedIn: true, bottomInset, navHidden: 1 });
    let tree = s.render();
    nodes(tree).find(node => node.props?.accessibilityLabel === "Select titles to change them together").props.onPress();
    tree = s.render();
    const dock = nodes(tree).find(node => typeof node.type === "function" && node.type.name === "BulkDock");
    const rendered = nodes(dock.type(dock.props));
    const shown = (style, edge) => style[0][edge] - style[1].transform[0].translateY;
    const bar = rendered.find(node => node.type === "Reanimated.View" && node.props.pointerEvents === "box-none").props.style;
    const strip = rendered.find(node => node.type === "Reanimated.View" && node.props.pointerEvents === "none").props.style;
    assert.equal(shown(bar, "bottom"), bottomInset, "into the navbar's place");
    assert.equal(shown(strip, "height"), bottomInset, "a solid strip under it, so posters do not show through");
    assert.ok(bar[1].bottom === undefined && strip[1].height === undefined, "they move by transform, so scrolling never re-runs layout");
  }
});

test("Library Add uses the applied Basic palette and its readable foreground, including live theme changes", () => {
  const palettes = loadModule("src/design/palettes.ts");
  const themes = loadModule("src/design/custom-theme.ts", { "./palettes": palettes });
  const options = { colors: palettes.palettes.classic.colors };
  const s = screen(375, options);
  const add = tree => nodes(tree).find(node => node.props?.accessibilityLabel === "Add anime to your library");
  assert.equal(add(s.render()).props.style({}).backgroundColor, palettes.palettes.classic.colors.accentFill ?? palettes.palettes.classic.colors.accent);
  for (const dark of [true, false]) {
    for (const primary of ["#D34C48", "#17685F", "#6750A4"]) {
      const colors = themes.resolveCustomTheme({ tokens: themes.generateTokens(primary, dark), dark });
      options.colors = colors;
      const button = add(s.render());
      assert.equal(button.props.style({}).backgroundColor, colors.accent);
      assert.equal(button.props.style({ pressed: true }).backgroundColor, colors.accent);
      assert.equal(nodes(button).find(node => node.type === "Icon").props.color, colors.accentText);
      assert.ok(themes.contrast(colors.accent, colors.accentText) >= 4.5);
    }
  }
});

test("reselecting Library scrolls to the top without resetting its search", () => {
  const s = screen();let tree = s.render();
  nodes(tree).find(node => node.props?.accessibilityLabel === "Search your anime").props.onChangeText("Show 1");
  tree = s.render();
  const scrolls = [];
  s.list(tree).props.ref.current = { getScrollResponder: () => ({ scrollTo: (value) => scrolls.push(value) }) };
  s.scrollToTop();
  s.scrollToTop(false);
  assert.deepEqual(JSON.parse(JSON.stringify(scrolls)), [{ y: 0, animated: true }, { y: 0, animated: false }]);
  assert.equal(nodes(s.render()).find(node => node.props?.accessibilityLabel === "Search your anime").props.value, "Show 1");
});

test("Library passes measured content and the filtered count to quick scroll, which seeks its native list", () => {
  const s = screen(375, { titles: Array.from({ length: 208 }, (_, id) => ({ id, title: `Show ${id}`, status: "planned", watched: 0, episodes: 12, score: null })) });
  let tree = s.render(); const list = s.list(tree); const scrolls = [];
  list.props.ref.current = { getScrollResponder: () => ({ scrollTo: value => scrolls.push(value) }) };
  list.props.onLayout({ nativeEvent: { layout: { height: 600 } } });
  list.props.onContentSizeChange(375, 10000);
  tree = s.render();
  const fast = nodes(tree).find(node => node.type === "LibraryFastScroll");
  assert.equal(fast.props.count, 208);
  assert.equal(fast.props.contentHeight, 10000);
  assert.equal(fast.props.viewportHeight, 600);
  fast.props.onSeek(9400);
  assert.deepEqual(JSON.parse(JSON.stringify(scrolls)), [{ y: 9400, animated: false }]);
  nodes(tree).find(node => node.props?.accessibilityLabel === "Search your anime").props.onChangeText("Show 20");
  assert.equal(nodes(s.render()).find(node => node.type === "LibraryFastScroll").props.count, 9);
});

test("tab switches preserve the chosen status and a new status link updates the mounted Library", async () => {
  const s = screen(375, { status: "planned" });
  let tree = s.render();
  nodes(tree).find(node => node.type === "FilterButton").props.onPress();
  tree = s.render();
  const statusMenu = () => nodes(s.render()).find(node => node.type === "FilterMenu" && node.props.label === "Status");
  assert.equal(statusMenu().props.value, "Plan to Watch");
  statusMenu().props.onChange("Completed");
  s.render();await s.focus();
  assert.equal(statusMenu().props.value, "Completed");
  s.setStatus("watching");s.render();await s.focus();
  assert.equal(statusMenu().props.value, "Watching");
  s.setStatus(undefined);s.render();await s.focus();
  assert.equal(statusMenu().props.value, "Watching");
});

test("watched, unrated titles form a collapsible section with Quick Rate and no permanent card", () => {
  const s = screen(375, { signedIn: true, titles: [
    { id: 1, title: "Finished", status: "completed", watched: 12, score: null },
    { id: 2, title: "Started", status: "watching", watched: 2, score: null },
    { id: 3, title: "Rated", status: "completed", watched: 12, score: 9 },
    { id: 4, title: "Planned", status: "planned", watched: 0, score: null },
    { id: 5, title: "Dropped", status: "dropped", watched: 3, score: null },
  ] });
  let list = s.list(s.render());
  assert.equal(list.props.ListHeaderComponent, undefined);
  assert.deepEqual(Array.from(list.props.sections, (section) => section.title), ["Watching", "Watched · not rated", "Plan to Watch", "Completed", "Dropped"]);
  let section = list.props.sections.find((section) => section.title === "Watched · not rated");
  const header = list.props.renderSectionHeader({ section });
  const quickRate = nodes(header).find((node) => node.props?.accessibilityLabel === "Quick Rate watched, unrated titles");
  assert.equal(quickRate.props.style({}).minHeight, 40);
  quickRate.props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(s.pushed)), [{ pathname: "/quick-rate", params: { source: "library" } }]);
  nodes(header).find((node) => node.props?.accessibilityLabel === "Watched · not rated, 1").props.onPress();
  list = s.list(s.render()); section = list.props.sections.find((section) => section.title === "Watched · not rated");
  assert.equal(section.data.length, 0);
  assert.ok(nodes(list.props.renderSectionHeader({ section })).some((node) => node.props?.accessibilityLabel === "Quick Rate watched, unrated titles"));
});

test("planned and already rated titles do not create the unrated section", () => {
  for (const options of [{}, { signedIn: true }, { signedIn: true, titles: [{ id: 1, title: "Rated", status: "completed", watched: 12, score: 8 }] }]) {
    const s = screen(375, options), list = s.list(s.render());
    assert.equal(list.props.ListHeaderComponent, undefined);
    assert.ok(list.props.sections.every((section) => section.title !== "Watched · not rated"));
  }
});

test("On hold stays together in All and the On hold filter, including unrated paused titles", () => {
  const s = screen(375, { signedIn: true, titles: [
    { id: 1, title: "Paused unrated", status: "on_hold", watched: 3, score: null },
    { id: 2, title: "Paused rated", status: "on_hold", watched: 5, score: 7 },
    { id: 3, title: "Paused not started", status: "on_hold", watched: 0, score: null },
    { id: 4, title: "Finished unrated", status: "completed", watched: 12, score: null },
  ] });
  let tree = s.render();
  const paused = s.list(tree).props.sections.find(section => section.title === "On hold");
  assert.equal(paused.count, 3);
  assert.deepEqual(Array.from(paused.data.flatMap(row => row.anime), anime => anime.id), [1, 2, 3]);
  const pending = s.list(tree).props.sections.find(section => section.title === "Watched · not rated");
  assert.deepEqual(Array.from(pending.quickRateIds), [4]);
  nodes(tree).find(node => node.type === "FilterButton").props.onPress();
  tree = s.render();
  nodes(tree).find(node => node.type === "FilterMenu" && node.props.label === "Status").props.onChange("On hold");
  const sections = s.list(s.render()).props.sections;
  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, "On hold");
  assert.equal(sections[0].count, 3);
});

test("legacy progress from cleared Watched titles cannot inflate the count or Quick Rate queue", () => {
  const s = screen(375, { signedIn: true, titles: [
    { id: 1, title: "Undone", status: null, watched: 12, score: null },
    { id: 2, title: "Planned again", status: "planned", watched: 12, score: null },
    { id: 3, title: "Finished", status: "completed", watched: 12, score: null },
  ] });
  const list = s.list(s.render());
  const pending = list.props.sections.find((section) => section.title === "Watched · not rated");
  assert.equal(pending.count, 1);
  const header = list.props.renderSectionHeader({ section: pending });
  assert.ok(nodes(header).some((node) => node.props?.accessibilityLabel === "Watched · not rated, 1"));
  nodes(header).find((node) => node.props?.accessibilityLabel === "Quick Rate watched, unrated titles").props.onPress();
  assert.deepEqual(JSON.parse(JSON.stringify(s.pushed)), [{ pathname: "/quick-rate", params: { source: "library" } }]);
});

test("Liked shows every hearted title, whatever its status, and a liked link opens it", async () => {
  const titles = [
    { id: 1, title: "Hearted and done", status: "completed", watched: 12, episodes: 12, score: 9, favorite: true },
    { id: 2, title: "Hearted, still watching", status: "watching", watched: 3, episodes: 12, score: null, favorite: true },
    { id: 3, title: "Not hearted", status: "completed", watched: 12, episodes: 12, score: 8 },
  ];
  const s = screen(375, { status: "liked", titles });
  const tree = s.render();
  const shown = s.list(tree).props.sections.flatMap((section) => section.data.flatMap((row) => row.anime ?? [])).map((anime) => anime.id).sort();
  assert.equal(JSON.stringify(shown), "[1,2]");
  nodes(tree).find(node => node.type === "FilterButton").props.onPress();
  assert.equal(nodes(s.render()).find(node => node.type === "FilterMenu" && node.props.label === "Status").props.value, "Liked");
});

test("unfolding and folding reflows every title without changing the saved density", async () => {
  const grid = screen(375, { columns: 3 });
  grid.render();
  await grid.focus();
  for (const [width, expected] of [[375, 3], [844, 6], [1024, 8], [375, 3]]) {
    grid.resize(width);
    const rows = grid.list(grid.render()).props.sections[0].data;
    assert.equal(rows[0].anime.length, expected);
    assert.deepEqual(Array.from(rows.flatMap(row => row.anime), item => item.id), Array.from({ length: 23 }, (_, i) => i));
  }
  assert.deepEqual(grid.persisted, []);
});

test("taste panels split on unfolded windows and stack with large text", () => {
  const { tasteLayout } = loadModule("src/design/taste-layout.ts");
  for (const [width, scale, split] of [[390, 1, false], [719, 1, false], [720, 1, true], [844, 1.5, false], [1280, 1, true]]) {
    const layout = tasteLayout(width, scale);
    assert.equal(layout.split, split);
    assert.equal(layout.panelWidth * (split ? 2 : 1) + (split ? layout.gap : 0) + 40, layout.contentWidth);
    assert.ok(layout.contentWidth <= width && layout.contentWidth <= 1040);
  }
});
