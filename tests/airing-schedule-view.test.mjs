import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (path) => ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const jsx = (type, props) => ({ type, props });
const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; }
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children), ...nodes(node.props?.ListHeaderComponent), ...nodes(node.props?.header)];
}
const schedule = {}, calendar = {};
vm.runInNewContext(compile("src/data/airing-schedule.ts"), { exports: schedule, Date, require: () => ({ createKeyedCache: () => ({}) }) });
vm.runInNewContext(compile("src/data/schedule-calendar.ts"), { exports: calendar, Date, require: () => schedule });
const entry = (id) => ({ id, title: `Show ${id}`, at: new Date(Date.now() + 3600000).toISOString(), episode: 5, total: 12, members: 100, projected: false });

function screen(options = {}) {
  const cells = [], effects = [], saved = [], calls = [];
  let index = 0;
  const slot = (create) => { const at = index++; return cells[at] ?? (cells[at] = create()); };
  const react = {
    memo: (fn) => fn,
    useState: (initial) => { const cell = slot(() => ({ value: typeof initial === "function" ? initial() : initial })); return [cell.value, (next) => { cell.value = typeof next === "function" ? next(cell.value) : next; }]; },
    useRef: (value) => slot(() => ({ current: value })),
    useMemo: (create, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, at) => dep !== cell.deps[at])) { cell.deps = deps; cell.value = create(); } return cell.value; },
    useCallback: (fn, deps) => react.useMemo(() => fn, deps),
    useEffect: (effect, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((dep, at) => dep !== cell.deps[at])) { cell.deps = deps; effects.push(() => { cell.cleanup?.(); cell.cleanup = effect(); }); } },
  };
  const modules = {
    react, "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": Object.fromEntries(["View", "Text", "Pressable", "RefreshControl"].map((name) => [name, name])),
    "react-native-reanimated": { FlatList: "FlatList" }, "expo-router": { router: { push: () => {} } },
    "../data/languages": { useLanguages: () => ({ locale: "en" }), useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), Icon: "Icon" }, "../design/scroll-chrome": { CHROME_TAB_BAR_HEIGHT: 48 },
    "../data/airing-schedule": { ...schedule, fetchWeeklySchedule: () => { const call = deferred(); calls.push(call); return call.promise; } },
    "../data/schedule-calendar": calendar,
    "../data/schedule-preferences": { loadScheduleView: () => options.preference ?? Promise.resolve("List"), saveScheduleView: (value) => saved.push(value) },
    "./schedule-calendar": { ScheduleCalendar: "ScheduleCalendar" }, "./pull-to-refresh": { PullToRefresh: "PullToRefresh" },
  };
  const exports = {};
  vm.runInNewContext(compile("src/components/airing-schedule.tsx"), { exports, require: (name) => modules[name] ?? {}, Date, queueMicrotask });
  const render = (props = {}) => {
    index = 0;
    const tree = exports.AiringSchedule({ pageSwipeGesture: {}, layout: { style: { flex: 1 }, contentContainerStyle: { paddingTop: 58, paddingBottom: 128 } }, ...props });
    effects.splice(0).forEach((effect) => effect());
    // The list sits inside its pull to refresh.
    return tree?.type === "PullToRefresh" ? Object.assign(tree.props.children, { refresh: tree.props }) : tree;
  };
  const control = (tree, label) => nodes(tree).find((node) => node.type === "Pressable" && (node.props.accessibilityLabel === label || node.props.children?.props?.children === label));
  return { render, control, saved, calls, week: (tree) => nodes(tree).find((node) => node.type === "ScheduleCalendar") };
}

test("List/Week changes retain Following and reuse the loaded schedule without another request", async () => {
  const s = screen(); s.render();
  s.calls[0].resolve({ entries: [entry(1), entry(2)], followed: new Map([[2, "watching"]]) }); await tick();
  let tree = s.render();
  s.control(tree, "Following").props.onPress(); tree = s.render();
  assert.equal(s.control(tree, "Calendar view").props.accessibilityState.checked, false);
  s.control(tree, "Calendar view").props.onPress(); tree = s.render();
  assert.equal(s.control(tree, "Calendar view").props.accessibilityState.checked, true);
  const week = s.week(tree);
  assert.ok(week);
  assert.deepEqual(Array.from(week.props.days.flatMap((day) => day.items), (item) => item.id), [2]);
  assert.equal(s.calls.length, 1); assert.deepEqual(s.saved, ["Week"]);
  s.control(tree, "Calendar view").props.onPress(); tree = s.render();
  assert.equal(s.control(tree, "Calendar view").props.accessibilityState.checked, false);
  assert.equal(s.week(tree), undefined);
  assert.equal(tree.props.data.filter((row) => row.type === "show").length, 1);
  assert.equal(s.calls.length, 1);
});

test("a late saved preference cannot undo the user's new view choice", async () => {
  const preference = deferred(), s = screen({ preference: preference.promise });
  s.render(); s.calls[0].resolve({ entries: [entry(1)], followed: new Map() }); await tick();
  let tree = s.render(); s.control(tree, "Calendar view").props.onPress();
  preference.resolve("List"); await tick(); tree = s.render();
  assert.ok(s.week(tree)); assert.deepEqual(s.saved, ["Week"]);
});

test("Today's calendar link overrides List for this visit and can reopen Week after a manual switch", async () => {
  const preference = deferred(), s = screen({ preference: preference.promise });
  s.render();
  s.render({ calendarRequest: 1 });
  s.calls[0].resolve({ entries: [entry(1)], followed: new Map() });
  preference.resolve("List"); await tick();
  let tree = s.render({ calendarRequest: 1 });
  assert.ok(s.week(tree), "a late stored List cannot replace the requested calendar");
  assert.deepEqual(s.saved, [], "opening a link leaves the saved view alone");
  s.control(tree, "Calendar view").props.onPress();
  tree = s.render({ calendarRequest: 1 });
  assert.equal(s.week(tree), undefined, "manual view selection remains available");
  s.render({ calendarRequest: 2 }); await tick();
  assert.ok(s.week(s.render({ calendarRequest: 2 })), "a later See all visit returns to Week");
  assert.deepEqual(s.saved, ["List"]);
});

test("an older initial load cannot replace a newer pull-to-refresh result", async () => {
  const s = screen(); let tree = s.render();
  tree.refresh.onRefresh();
  assert.equal(s.calls.length, 2);
  s.calls[1].resolve({ entries: [entry(2)], followed: new Map() }); await tick();
  s.calls[0].resolve({ entries: [entry(1)], followed: new Map() }); await tick();
  tree = s.render();
  assert.deepEqual(Array.from(tree.props.data.filter((row) => row.type === "show"), (row) => row.entry.id), [2]);
  assert.equal(tree.refresh.refreshing, false);
});


test("one List/Calendar switch uses app-sized icons and aligns with browse filters", async () => {
  const s = screen(); s.render(); s.calls[0].resolve({ entries: [entry(1)], followed: new Map([[1, "watching"]]) }); await tick();
  let tree = s.render();
  const toggle = s.control(tree, "Calendar view");
  assert.equal(toggle.props.accessibilityRole, "switch");
  assert.equal(nodes(tree).filter((node) => node.props?.accessibilityRole === "switch").length, 1);
  assert.equal(toggle.props.style({ pressed: false }).height, 36);
  assert.deepEqual(nodes(toggle).filter((node) => node.type === "Icon").map((node) => node.props.name), ["list-outline", "calendar-outline"]);
  assert.ok(nodes(tree).every((node) => typeof node.props?.children !== "string" || !node.props.children.includes("Times in your time zone")));
  const controlRow = nodes(tree).find((node) => node.type === "View" && node.props?.style?.minHeight === 48);
  assert.ok(controlRow, "schedule controls align in the same 48dp filter row used by Charts");
  s.control(tree, "Following").props.onPress(); tree = s.render();
  assert.equal(s.control(tree, "Following").props.style({ pressed: false }).minHeight, 36);
  assert.equal(s.control(tree, "Following").props.accessibilityState.selected, true);
  s.control(tree, "Following").props.onPress(); tree = s.render();
  assert.equal(s.control(tree, "Following").props.accessibilityState.selected, false);
});
