import { chromeBlurMock } from "./helpers/chart-mocks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

chromeBlurMock.setChromeBlurPaused = () => {};
const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function FlatList({ data = [], renderItem, ListEmptyComponent }) {
  return { type: "FlatList", props: { children: data.length ? data.map((item, index) => renderItem({ item, index })) : ListEmptyComponent ?? null } };
}
const all = (node) => !node || typeof node !== "object" ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...(node.type === FlatList ? all(FlatList(node.props)) : []), ...all(node.props?.children)];
const find = (tree, type) => all(tree).find((node) => node.type === type);
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const review = (id, userId = id) => ({ id, animeId: 1, userId, username: id, content: id, score: 9, createdAt: "2026-10-18", likeCount: 2, likedByMe: false });

function setup(fetch = async (_id, filter) => [review(filter)]) {
  let current, animeId = "1";
  const calls = [], routes = [], timings = [], blocked = new Set();
  function instance(component) {
    const state = { hooks: [], cursor: 0, effects: [] };
    return { render(props) {
      current = state; state.cursor = 0; state.effects = [];
      const result = component(props);
      state.effects.forEach((effect) => effect());
      return result;
    } };
  }
  const react = {
    useState(initial) {
      const index = current.cursor++, hooks = current.hooks;
      if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial;
      return [hooks[index], (next) => { hooks[index] = typeof next === "function" ? next(hooks[index]) : next; }];
    },
    useEffect(effect, deps) {
      const index = current.cursor++, hooks = current.hooks;
      if (!hooks[index] || deps.some((value, i) => value !== hooks[index].deps[i])) current.effects.push(() => {
        hooks[index]?.cleanup?.(); hooks[index] = { deps, cleanup: effect() };
      });
    },
    useCallback: (callback) => callback,
    useMemo: (callback) => callback(),
    useRef(initial) { const index = current.cursor++; return current.hooks[index] ??= { current: initial }; },
  };
  react.useLayoutEffect = react.useEffect;
  const completions = [];
  const modules = {
    "../../../data/languages": { useStrings: () => key => key },
    react,
    "react/jsx-runtime": { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }), Fragment: "Fragment" },
    "react-native": { View: "View", Text: "Text", ScrollView: "ScrollView", FlatList, Pressable: "Pressable", useWindowDimensions: () => ({ width: 360 }) },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView", useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "../../../data/use-tab-analytics": { useTabAnalytics() {}, useCompatibilityView() {} },
    "expo-router": { Stack: { Screen: "Stack.Screen" }, router: { push: (route) => routes.push(route), back: () => routes.push("back") }, useLocalSearchParams: () => ({ id: animeId }) },
    "react-native-gesture-handler": { GestureDetector: "GestureDetector", Gesture: { Pan() {
      const gesture = { handlers: {} };
      for (const name of ["activeOffsetX", "failOffsetY", "onTouchesMove", "onStart", "onUpdate", "onEnd", "onFinalize"]) gesture[name] = (value) => { gesture.handlers[name] = value; return gesture; };
      return gesture;
    } } },
    "react-native-reanimated": { __esModule: true, default: { View: "Animated.View" }, cancelAnimation() {}, Easing: { cubic: (v) => v, out: (v) => v }, useSharedValue: (initial) => react.useRef({ value: initial }).current,
      useAnimatedStyle: (style) => style(), withTiming: (value, options, finish) => { timings.push({ value, options }); if (finish) completions.push(finish); return value; } },
    "react-native-worklets": { scheduleOnRN: (callback, ...args) => callback(...args) },
    "../design/motion": { useReducedMotion: () => false },
    "./chrome-blur": chromeBlurMock, "../design/chrome-blur": chromeBlurMock, "../../design/chrome-blur": chromeBlurMock,
    "../design/lazy-pages": { useMountedPages: (_index, count) => Array(count).fill(true) },
    "../design/drag-lock": { pagerBlocked: () => false },
    "../design/use-event-callback": { useEventCallback: (fn) => fn },
    "./app-ui": { TabLabel: "TabLabel" },
    "../../../data/app-data": { useLibraryData: () => ({ library: [] }), useCatalogData: () => ({ catalog: [{ id: 1, title: "Frieren" }] }) },
    "../../../data/title-page-cache": { loadAnimeDetail: async () => null },
    "../../../data/anime-community": { fetchAnimeReviews: (id, filter) => { calls.push([id, filter]); return fetch(id, filter); } },
    "../../../data/blocks": { useBlockedUsers() {}, isBlocked: (id) => blocked.has(id) },
    "../../../components/screen-header": { ScreenHeader: "ScreenHeader" },
    "../../../components/user-avatar": { UserAvatar: "UserAvatar" },
    "../../../components/home-skeletons": { PostSkeleton: "PostSkeleton" },
    "../../../data/feed-preview": { rememberReviewPreview() {} },
    "../../../components/likes-sheet": { LikeCount: "LikeCount" },
    "../../../components/review-preview": { ReviewPreview: "ReviewPreview" },
  };
  const ui = { useUI: () => ({ c: { accent: "gold", background: "black" }, s: {} }), Icon: "Icon" };
  modules["../design/ui"] = modules["../../../design/ui"] = ui;
  modules["../design/haptics"] = { haptic() {} };
  modules["../design/scroll-chrome"] = modules["../../../design/scroll-chrome"] = { CHROME_TAB_BAR_HEIGHT: 46, ChromeTabBar: "ChromeTabBar" };
  function load(file) {
    const exports = {};
    vm.runInNewContext(compile(file), { exports, require: (name) => { assert.ok(modules[name], `missing mock ${name}`); return modules[name]; } });
    return exports;
  }
  modules["./motion"] = modules["../design/motion"];
  modules["./drag-lock"] = modules["../design/drag-lock"];
  modules["./use-event-callback"] = modules["../design/use-event-callback"];
  modules["../design/swipe-tab-motion"] = load("src/design/swipe-tab-motion.ts");
  const { SwipeTabs } = load("src/components/swipe-tabs.tsx");
  modules["../../../components/swipe-tabs"] = { SwipeTabs };
  const page = instance(load("src/app/anime/[id]/reviews.tsx").default), pager = instance(SwipeTabs), pages = new Map();
  function screen() {
    const root = page.render();
    const props = find(root, SwipeTabs).props;
    const tabs = pager.render(props), lists = new Map();
    for (const node of all(tabs).filter((node) => typeof node.type === "function" && node.type.name === "ReviewsList")) {
      if (!pages.has(node.props.filter)) pages.set(node.props.filter, instance(node.type));
      lists.set(node.props.filter, pages.get(node.props.filter).render(node.props));
    }
    return { root, tabs, lists, selected: props.value };
  }
  function swipe(tree, translationX) {
    const gesture = find(tree.tabs, "GestureDetector").props.gesture.handlers;
    gesture.onStart(); gesture.onUpdate({ translationX }); gesture.onEnd({ translationX, velocityX: 0 }, true);
    completions.splice(0).forEach(finish => finish(true));
  }
  return { screen, swipe, calls, routes, timings, blocked, setAnime: (id) => { animeId = id; } };
}

const cards = (tree) => all(tree).filter((node) => node.type?.name === "ReviewItem");
const tab = (tree, label) => all(tree.tabs).find((node) => node.props?.accessibilityRole === "tab" && find(node, "TabLabel")?.props.label === label);

test("each reviews tab keeps its own list, filters blocked authors, and opens the right review", async () => {
  const m = setup(); m.blocked.add("blocked");
  let tree = m.screen(); await flush(); tree = m.screen();
  const initial = cards(tree.lists.get("Popular"))[0].props.review;
  tab(tree, "Friends").props.onPress(); tree = m.screen();
  assert.equal(cards(tree.lists.get("Friends"))[0].props.review.id, "Friends");
  tab(tree, "Popular").props.onPress(); tree = m.screen();
  assert.equal(cards(tree.lists.get("Popular"))[0].props.review, initial);
  assert.equal(m.calls.filter(([, filter]) => filter === "Popular").length, 1, "switching back reuses the mounted list rather than resetting it");
  const popular = cards(tree.lists.get("Popular"))[0];
  popular.props.onOpen();
  assert.equal(m.routes[0].pathname, "/anime/[id]/review/[reviewId]");
  assert.deepEqual({ ...m.routes[0].params }, { id: "1", reviewId: "Popular" });
  m.blocked.add("Popular"); tree = m.screen();
  assert.equal(cards(tree.lists.get("Popular")).length, 0);
  assert.equal(cards(tree.lists.get("Friends")).length, 1);
});
