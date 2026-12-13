import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const jsx = (type, props) => ({ type, props });
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children), ...nodes(node.props?.ListHeaderComponent)];
}
function calendar() {
  const schedule = {}, calendar = {}, exports = {}, pushed = [];
  vm.runInNewContext(compile("src/data/airing-schedule.ts"), { exports: schedule, Date, require: () => ({ createKeyedCache: () => ({}) }) });
  vm.runInNewContext(compile("src/data/schedule-calendar.ts"), { exports: calendar, Date, require: () => schedule });
  const modules = {
    "../data/languages": { useLanguages: () => ({ locale: "en" }), useStrings: () => key => key },
    react: { memo: (fn) => fn, useCallback: (fn) => fn, useMemo: (fn) => fn(), useState: (value) => [value, () => {}] },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { Pressable: "Pressable", RefreshControl: "RefreshControl", Text: "Text", View: "View", useWindowDimensions: () => ({ width: 375, fontScale: 1 }) },
    "react-native-reanimated": { ScrollView: "HorizontalScroll", FlatList: "FlatList", View: "AnimatedView", useSharedValue: (value) => ({ value }), useAnimatedScrollHandler: (fn) => fn, useAnimatedStyle: (fn) => fn },
    "react-native-gesture-handler": { GestureDetector: "GestureDetector" },
    "expo-router": { router: { push: (value) => pushed.push(value) } },
    "../data/airing-schedule": schedule, "../data/schedule-calendar": calendar,
    "../design/drag-lock": { dragLockHandlers: {}, sidewaysScrollerGesture: () => ({}) },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }) },
    "../design/scroll-chrome": { CHROME_TAB_BAR_HEIGHT: 48 }, "./cover-image": { CoverImage: "CoverImage" },
  };
  vm.runInNewContext(compile("src/components/schedule-calendar.tsx"), { exports, require: (name) => modules[name] });
  const entry = { id: 1, title: "A title that should only be in the accessible label", at: new Date().toISOString(), episode: 5, members: 1 };
  const days = calendar.scheduleCalendarDays([entry], Date.now());
  const onScroll = () => {}, ref = {};
  const tree = exports.ScheduleCalendar({ days, followed: new Map([[1, "watching"]]), listRef: ref, layout: { style: { flex: 1 }, contentContainerStyle: { paddingTop: 58, paddingBottom: 128 }, onScroll, scrollEventThrottle: 16 }, header: "Controls", refreshing: false, onRefresh: () => {}, pageSwipeGesture: {} });
  return { tree, pushed, entry, onScroll, ref, exports, days };
}

test("calendar keeps page gutters and controls in its scrolling header", () => {
  const s = calendar();
  const horizontal = nodes(s.tree).find((node) => node.type === "HorizontalScroll");
  assert.equal(horizontal.props.style.marginHorizontal, 20);
  const list = nodes(s.tree).find((node) => node.type === "FlatList");
  assert.equal(list.props.ref, s.ref); assert.equal(list.props.onScroll, s.onScroll);
  assert.equal(list.props.contentContainerStyle.paddingRight, 20);
  assert.equal(list.props.stickyHeaderIndices, undefined);
  const controls = nodes(list.props.ListHeaderComponent).find((node) => node.type === "AnimatedView");
  assert.equal(controls.props.children, "Controls");
  assert.equal(controls.props.style[0].width, 335);
  horizontal.props.onScroll({ contentOffset: { x: 120 } });
  assert.equal(controls.props.style[1]().transform[0].translateX, 120, "controls remain horizontally reachable without becoming vertically fixed");
});

test("calendar cells show small posters and badges while retaining title navigation and accessibility", () => {
  const s = calendar(), list = nodes(s.tree).find((node) => node.type === "FlatList");
  const row = list.props.renderItem({ item: list.props.data[0] });
  const poster = nodes(row).find((node) => typeof node.type === "function");
  const cell = poster.type(poster.props);
  assert.match(cell.props.accessibilityLabel, /A title that should only be in the accessible label/);
  assert.ok(nodes(cell).every((node) => node.type !== "Text" || node.props.children !== s.entry.title));
  const artwork = nodes(cell).find((node) => node.type === "CoverImage");
  assert.equal(artwork.props.width, 108);
  assert.equal(cell.props.style({ pressed: false }).height, artwork.props.style.height);
  cell.props.onPress();
  assert.equal(s.pushed[0].params.id, "1");
});

test("Today's preview shares calendar posters, limits each day, and leaves vertical scrolling to Today", () => {
  const s = calendar();
  s.days[0].items = Array.from({ length: 5 }, (_, index) => ({ ...s.entry, id: index + 1 }));
  const tree = s.exports.ScheduleCalendarPreview({ days: s.days, followed: new Map([[1, "watching"]]), pageSwipeGesture: {} });
  const board = nodes(tree).find((node) => node.type === "HorizontalScroll");
  assert.ok(board.props.horizontal);
  assert.equal(nodes(tree).some((node) => node.type === "FlatList"), false, "no vertical list nested inside Today");
  const components = nodes(tree).filter((node) => typeof node.type === "function");
  const posters = components.filter((node) => node.props.entry);
  assert.equal(posters.length, 2);
  assert.equal(posters[0].props.state, "watching");
  const cell = posters[0].type(posters[0].props);
  assert.match(cell.props.accessibilityLabel, /episode 5/);
  cell.props.onPress(); assert.equal(s.pushed[0].params.id, "1");
  assert.ok(nodes(tree).some((node) => node.type === "Text" && node.props.children === "+3 more"));
  assert.ok(nodes(tree).some((node) => node.type === "Text" && node.props.children === "No airings"));
  const today = components.find((node) => node.props.day?.today);
  assert.match(today.type(today.props).props.accessibilityLabel, /Today/);
});
