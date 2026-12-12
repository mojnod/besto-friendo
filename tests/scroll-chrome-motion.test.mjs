import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { loadModule, jsxRuntime, transpile, chromeBlurMock } from "./helpers/chart-mocks.mjs";
import { fakeClock } from "./helpers/fake-clock.mjs";

const scrollEvent = (y, content = 2000, viewport = 600) => ({ contentOffset: { y }, contentSize: { height: content }, layoutMeasurement: { height: viewport } });

function setup({ reduced = false, headerTravel = 94, navigationHeight = 78 } = {}) {
  const contexts = [], focuses = [], reactions = [], animations = [], hidden = [], positions = [];
  const clock = fakeClock();
  let state, stateIndex = 0;
  const react = {
    createContext: value => { const context = { value }; contexts.push(context); return context; },
    useContext: context => context.value,
    useRef: current => ({ current }), useCallback: fn => fn,
    useMemo: fn => fn(),
    useState: initial => {
      const key = ["scrolled", "hidden", "navigationHidden", "overImage"][stateIndex++];
      return [initial, value => { state[key] = value; if (key === "hidden") hidden.push(value); }];
    },
  };
  const modules = {
    react, "react/jsx-runtime": jsxRuntime, "react-native": { View: "View" },
    "react-native-reanimated": {
      __esModule: true,
      default: { View: "AnimatedView" },
      useSharedValue: value => ({ value }), useAnimatedStyle: fn => fn(),
      useDerivedValue: fn => ({ get value() { return fn(); } }),
      useAnimatedScrollHandler: handlers => handlers,
      useAnimatedReaction: (prepare, react) => reactions.push(() => react(prepare())),
      withTiming: (target, options) => { animations.push({ target, ...options }); return target; },
      withDelay: (_, value) => value,
      cancelAnimation() {}, Easing: { out: fn => fn, cubic: "cubic" },
    },
    "react-native-worklets": { scheduleOnRN: (fn, ...args) => fn(...args) },
    "expo-router": { useFocusEffect: effect => focuses.push(effect) },
    "./motion": { useReducedMotion: () => reduced },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "./chrome-blur": chromeBlurMock, "../design/chrome-blur": chromeBlurMock, "../../design/chrome-blur": chromeBlurMock,
  };
  const chrome = {};
  vm.runInNewContext(transpile("src/design/scroll-chrome.tsx"), {
    exports: chrome, require: (name) => modules[name], setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
  });
  const provider = chrome.ScrollChromeProvider({ children: null, navigationHeight });
  state = provider.props.children.props.value;
  contexts[0].value = state;
  contexts[1].value = provider.props.value;
  const { progress, solid } = state;
  let handlers = chrome.useChromeScroll(offset => positions.push(offset), "Today", true, undefined, headerTravel);
  let blur = focuses[0]();
  const flush = () => reactions.forEach(react => react());
  const scroll = (y, content = 2000, viewport = 600) => {
    handlers.onScroll(scrollEvent(y, content, viewport));
    flush();
  };
  return { chrome, state, progress, solid, get handlers() { return handlers; }, hidden, positions, animations, scroll, flush, clock,
    blur: () => blur(), focus: () => { blur = focuses[0](); },
    switchTab: key => { blur(); handlers = chrome.useChromeScroll(offset => positions.push(offset), key, true, undefined, headerTravel); blur = focuses.at(-1)(); flush(); },
    mountInactive: () => { const inactive = chrome.useChromeScroll(undefined, "inactive", false); focuses.at(-1)(); return inactive; } };
}

test("partial drags move the bars by the exact scroll delta and release leaves them in place", () => {
  const s = setup();
  s.scroll(100);
  s.handlers.onBeginDrag(); s.scroll(124);
  assert.ok(Math.abs(s.progress.value * 94 - 24) < 1e-9);
  assert.ok(Math.abs(s.state.navigationProgress.value * 78 - 24) < 1e-9);
  s.handlers.onEndDrag(); s.flush();
  assert.ok(Math.abs(s.progress.value * 94 - 24) < 1e-9);
  assert.equal(s.state.hidden, false);
  s.handlers.onBeginDrag(); s.scroll(112);
  assert.ok(Math.abs(s.progress.value * 94 - 12) < 1e-9);
  assert.ok(Math.abs(s.state.navigationProgress.value * 78 - 12) < 1e-9);
  s.scroll(100); s.handlers.onEndDrag(); s.flush();
  assert.ok(s.progress.value < 1e-9);
  assert.equal(s.state.hidden, false);
});

test("a flick continues hiding and settles when momentum ends", () => {
  const s = setup(); s.scroll(0);
  s.handlers.onBeginDrag(); s.scroll(18); s.handlers.onEndDrag();
  s.handlers.onMomentumBegin(); s.scroll(70); s.scroll(200); s.handlers.onMomentumEnd(); s.flush();
  assert.equal(s.progress.value, 1);
  assert.equal(s.state.hidden, true);
});

test("both bars reverse immediately at their own full travel, with no dead zone", () => {
  const s = setup(); s.scroll(200); s.progress.value = 1;
  s.state.navigationProgress.value = 1;
  s.handlers.onBeginDrag(); s.scroll(198); s.handlers.onEndDrag(); s.flush();
  assert.equal(s.progress.value, 92 / 94);
  assert.equal(s.state.navigationProgress.value, 76 / 78);
});

test("the last native drag sample and quick reversals keep the bars in step", () => {
  const s = setup();
  s.scroll(100); s.handlers.onBeginDrag(scrollEvent(100));
  s.scroll(118); s.handlers.onEndDrag(scrollEvent(123));
  const check = (distance, offset) => {
    assert.ok(Math.abs(s.progress.value * 94 - distance) < 1e-9);
    assert.ok(Math.abs(s.state.navigationProgress.value * 78 - distance) < 1e-9);
    assert.equal(s.state.offset.value, offset);
  };
  check(23, 123);
  assert.equal(s.positions.at(-1), 123, "the final position is reported even inside the normal reporting interval");
  s.handlers.onMomentumBegin(scrollEvent(127));
  s.handlers.onBeginDrag(scrollEvent(127));
  s.handlers.onMomentumEnd(scrollEvent(133));
  s.scroll(117); check(17, 117);
  s.handlers.onEndDrag(scrollEvent(115));
  s.handlers.onMomentumBegin(scrollEvent(113));
  s.handlers.onMomentumEnd(scrollEvent(108));
  check(8, 108);
});

test("small reversals at the profile banner boundary leave the header background steady", () => {
  const s = setup(); s.scroll(180); s.handlers.onBeginDrag();
  assert.equal(s.solid.value, 1);
  for (const offset of [169, 176, 167, 180]) {
    s.scroll(offset);
    assert.equal(s.solid.value, 1);
  }
  s.scroll(154);
  assert.equal(s.solid.value, 0);
});

test("pagination shrinking content and programmatic scrolls do not reveal hidden navigation", () => {
  const s = setup(); s.scroll(1400); s.progress.value = 1;
  s.handlers.onBeginDrag(); s.handlers.onEndDrag();
  s.handlers.onMomentumBegin(); s.scroll(1300, 1900);
  assert.equal(s.progress.value, 1, "Android clamping to a shorter list is not an upward gesture");
  s.handlers.onMomentumEnd(); s.scroll(900);
  assert.equal(s.progress.value, 1, "offset changes without a drag or momentum do not move chrome");
});

test("the list moving its offset to keep rows still while content resizes does not move the header", () => {
  const s = setup(); s.scroll(1200); s.progress.value = 0.8;
  s.handlers.onBeginDrag(); s.scroll(1180);
  const visible = s.progress.value;
  assert.ok(visible < 0.8, "scrolling up starts revealing the header");
  s.scroll(1320, 2140);
  assert.equal(s.progress.value, visible, "rows above settling taller push the offset down, which is not scrolling down");
  s.scroll(1300, 2140);
  assert.ok(s.progress.value < visible, "the member's own upward scrolling keeps revealing it");
  s.handlers.onEndDrag(); s.flush();
  assert.ok(Math.abs(s.progress.value - (0.8 - 40 / 94)) < 1e-9, "release keeps exactly the position reached by scrolling");
});

test("rubber band overscroll at the bottom does not reverse the scroll direction", () => {
  const s = setup(); s.scroll(1390); s.progress.value = 1;
  s.handlers.onBeginDrag(); s.scroll(1440); s.scroll(1400); s.handlers.onEndDrag(); s.flush();
  assert.equal(s.progress.value, 1);
  assert.equal(s.positions.at(-1), 1390, "small clamped changes do not trigger position reporting");
});

test("returning to the top always restores navigation; short lists cannot hide it", () => {
  const s = setup(); s.scroll(100); s.progress.value = 1;
  s.handlers.onBeginDrag();
  s.scroll(0); s.handlers.onEndDrag(); s.flush();
  assert.equal(s.progress.value, 0);
  s.handlers.onBeginDrag(); s.scroll(50, 300, 600); s.handlers.onEndDrag();
  assert.equal(s.progress.value, 0);
});

test("late events from a blurred screen are ignored, and focusing a screen brings navigation back", () => {
  const s = setup(); s.scroll(100);
  s.handlers.onBeginDrag(); s.scroll(200); s.handlers.onEndDrag(); s.flush();
  assert.equal(s.progress.value, 1);
  s.blur();
  s.handlers.onMomentumBegin(); s.scroll(400); s.handlers.onMomentumEnd();
  assert.equal(s.progress.value, 1, "the old screen's coast does not move navigation");
  assert.equal(s.state.hidden, true, "blur does not enable invisible navigation");
  s.focus(); s.flush();
  assert.equal(s.progress.value, 0, "the screen coming into view shows its header, not a header-sized gap");
  assert.equal(s.state.hidden, false);
});

test("returning from a drilldown keeps the list offset before the first scroll event", () => {
  const s = setup();
  s.scroll(240);
  s.blur();
  s.state.offset.value = 0;
  s.focus();
  assert.equal(s.state.offset.value, 240);
  s.blur();
  s.focus();
  assert.equal(s.state.offset.value, 240, "a visit with no new scroll event keeps the last position");
  s.scroll(0);
  s.blur();
  s.focus();
  assert.equal(s.state.offset.value, 0);
});

test("pull to refresh only claims a downward gesture that starts at the top", () => {
  const offset = { value: 240 };
  const handlers = {};
  const styles = [];
  const reactions = [];
  const timings = [];
  const gesture = new Proxy({}, { get: (_, name) => (callback) => { handlers[name] = callback; return gesture; } });
  const { PullToRefresh } = loadModule("src/components/pull-to-refresh.tsx", {
    react: { useEffect() {}, useMemo: (fn) => fn(), useReducer: () => [0, () => {}] }, "react/jsx-runtime": jsxRuntime,
    "react-native": { ActivityIndicator: "ActivityIndicator", StyleSheet: { create: (styles) => styles } },
    "react-native-gesture-handler": { Gesture: { Pan: () => gesture } },
    "react-native-reanimated": { __esModule: true, default: {}, Easing: { out: (fn) => fn }, interpolate: () => 1, useAnimatedStyle: (fn) => { styles.push(fn); }, useAnimatedReaction: (prepare, react) => reactions.push(() => react(prepare())), useSharedValue: (value) => ({ value }), withTiming: (value) => { timings.push(value); return value; } },
    "react-native-worklets": { scheduleOnRN: (fn) => fn() },
    "../design/ui": { useUI: () => ({ c: {} }) },
    "../design/scroll-chrome": { useScrollChromeActions: () => ({ offset }) },
    "../design/use-event-callback": { useEventCallback: (callback) => callback },
    "../data/anilist/client": { forgetAniListResponses: () => {} },
  });
  let refreshed = 0;
  const tree = PullToRefresh({ refreshing: false, onRefresh: () => { refreshed++; } });
  const indicator = (element) => element.props.children.props.children[0].props.children.props.children;
  assert.equal(indicator(tree).type, "ActivityIndicator", "the drag uses the spinning circle");
  let state = "pending";
  const manager = { fail: () => { state = "failed"; }, activate: () => { state = "active"; } };
  const touch = (absoluteY) => ({ allTouches: [{ absoluteX: 0, absoluteY }] });
  handlers.onTouchesDown(touch(100), manager);
  assert.equal(state, "failed", "scrolling can start below the top without arming refresh");

  offset.value = 0;
  handlers.onTouchesDown(touch(100), manager);
  handlers.onTouchesMove(touch(280), manager);
  assert.equal(state, "active");
  handlers.onUpdate({ absoluteY: 200 });
  const initialRotation = Number.parseFloat(styles[1]().transform[2].rotate);
  handlers.onUpdate({ absoluteY: 280 });
  assert.ok(initialRotation > 0 && Number.parseFloat(styles[1]().transform[2].rotate) > initialRotation, "the indicator rotates with the pull distance");
  handlers.onEnd({}, false);
  handlers.onFinalize({}, false);
  assert.equal(refreshed, 0);
  handlers.onTouchesDown(touch(100), manager);
  handlers.onTouchesMove(touch(280), manager);
  handlers.onUpdate({ absoluteY: 280 });
  handlers.onEnd({}, true);
  assert.equal(refreshed, 1);
  assert.equal(styles[0]().transform[0].translateY, 56);
  offset.value = 4;
  assert.equal(styles[0]().transform[0].translateY, 56, "the scroller's transform does not track every offset");
  reactions.forEach((reaction) => reaction());
  assert.equal(styles[0]().transform[0].translateY, 0, "scrolling away collapses the refresh space even while the request runs");
  const calls = timings.length;
  for (const y of [16, 30, 0, 24]) {
    offset.value = y;
    reactions.forEach((reaction) => reaction());
    assert.equal(styles[0]().transform[0].translateY, 0);
  }
  assert.equal(timings.length, calls, "later scroll events neither restart the animation nor bring back the gap");
  assert.equal(indicator(PullToRefresh({ refreshing: true, onRefresh() {} })).type, "ActivityIndicator", "the circle continues through the refresh");
});

test("switching page tabs brings navigation back, and restored top-offset events keep it shown", () => {
  const s = setup(); s.scroll(100);
  s.handlers.onBeginDrag(); s.scroll(200); s.handlers.onEndDrag(); s.flush();
  assert.equal(s.progress.value, 1);
  for (const key of ["Seasonal", "Charts", "Following", "Episode Chat"]) {
    s.progress.value = 1; s.flush();
    s.switchTab(key);
    s.scroll(0); s.scroll(0); s.scroll(20); s.scroll(0);
    s.handlers.onMomentumBegin(); s.handlers.onMomentumEnd(); s.flush();
    assert.equal(s.progress.value, 0, `${key} shows the header when it comes into view`);
    assert.equal(s.state.hidden, false);
  }
});

test("a tab switch brings both bars back from any position", () => {
  const s = setup();
  for (const progress of [0, 0.65, 1]) {
    s.progress.value = progress; s.flush();
    const count = s.animations.length;
    s.switchTab(`pane-${progress}`);
    assert.equal(s.progress.value, 0);
    assert.equal(s.state.navigationProgress.value, 0);
    assert.deepEqual(s.animations.slice(count).map((animation) => animation.target), [0, 0]);
  }
});

test("the first upward gesture after a tab switch works before the restored list emits onScroll", () => {
  const s = setup(); s.progress.value = 1; s.flush(); s.switchTab("Following");
  s.handlers.onBeginDrag({ contentOffset: { y: 400 }, contentSize: { height: 2000 }, layoutMeasurement: { height: 600 } });
  s.scroll(380); s.handlers.onEndDrag(); s.flush();
  assert.equal(s.progress.value, 0);
  assert.equal(s.state.hidden, false);
});

test("an explicit scroll-to-top action reveals navigation even when the list is already at the top", () => {
  const s = setup(); let calls = 0;
  s.chrome.useScrollChromeActions().registerScrollToTop(() => calls++);
  s.progress.value = 1; s.flush();
  s.state.scrollToTop(); s.flush();
  assert.equal(calls, 1);
  assert.equal(s.progress.value, 0);
  assert.equal(s.state.hidden, false);
  assert.equal(s.animations.at(-1).duration, 160);
});

test("reduced motion removes the explicit reveal animation time", () => {
  const s = setup({ reduced: true }); s.scroll(100); s.progress.value = 1;
  const commands = [];
  s.state.registerScrollToTop((animated) => commands.push(animated));
  s.state.scrollToTop(); s.flush();
  assert.equal(s.progress.value, 0);
  assert.equal(s.animations.at(-1).duration, 0);
  assert.deepEqual(commands, [false]);
});

test("an interrupted native animation is finished at offset zero, without hiding the bars", async () => {
  const s = setup();
  s.scroll(350);
  s.handlers.onBeginDrag(scrollEvent(350));
  s.handlers.onEndDrag(scrollEvent(360));
  s.handlers.onMomentumBegin(scrollEvent(390));
  const commands = [];
  s.state.registerScrollToTop((animated) => {
    commands.push(animated);
    if (!animated) s.scroll(0);
  });
  s.state.scrollToTop();
  s.scroll(410);
  assert.equal(s.progress.value, 0, "a late report from the previous flick cannot hide navigation during the return");
  s.scroll(36);
  await s.clock.advance(500);
  assert.deepEqual(commands, [true, false]);
  assert.equal(s.state.offset.value, 0);
  assert.equal(s.progress.value, 0);
  assert.equal(s.state.navigationProgress.value, 0);
  assert.equal(s.state.scrollingToTop.value, false);
});

test("the top check leaves a completed scroll, a new drag and a tab switch alone", async () => {
  for (const interrupt of [
    (s) => s.scroll(0),
    (s) => s.handlers.onBeginDrag(scrollEvent(170)),
    (s) => s.switchTab("Another pane"),
    (_s, unregister) => unregister(),
  ]) {
    const s = setup(); s.scroll(400);
    const commands = [];
    const unregister = s.state.registerScrollToTop((animated) => commands.push(animated));
    s.state.scrollToTop(); s.scroll(170);
    interrupt(s, unregister);
    await s.clock.advance(500);
    assert.deepEqual(commands, [true]);
    assert.equal(s.state.scrollingToTop.value, false);
  }
});

test("the page edge, stacked tabs and visible rows track the same drag in fixed screen coordinates", () => {
  const s = setup();
  s.scroll(0);
  s.handlers.onBeginDrag();
  for (const offset of [0, 11, 47, 81, 94, 75, 31, 0]) {
    s.scroll(offset);
    const frame = s.chrome.ChromeFrame({ topInset: 24, children: "page" });
    assert.equal(frame.props.style.overflow, "hidden", "clipped at the screen edge");
    assert.equal(frame.props.style.paddingTop, 24);
    const tabs = s.chrome.ChromeTabBar({ fullHide: true, children: "tabs" });
    const tabsBottom = tabs.props.style.height + tabs.props.children.props.style.transform[0].translateY;
    const viewport = s.chrome.ChromePageViewport({ children: "page" });
    const clipShift = viewport.props.style[1].transform[0].translateY;
    const inner = viewport.props.children;
    const scrollShift = inner.props.style[1].transform[0].translateY;
    assert.equal(inner.props.children, "page");
    assert.equal(inner.props.style[1].opacity, undefined, "page content stays fully visible while the bars fade");
    assert.equal(viewport.props.style[0].overflow, "hidden");
    assert.equal(tabs.props.style.height + viewport.props.style[0].marginTop, 0);
    assert.ok(Math.abs(clipShift - tabsBottom) < 1e-9, "the visible page starts exactly where the tabs end");
    assert.ok(Math.abs(104 - offset - clipShift - 10) < 1e-9, "the first row keeps its initial gap as it follows the drag");
    assert.ok(clipShift + scrollShift === 0, "clipping never changes the native scroll coordinate");
    const insideScroller = s.chrome.ChromeSpacer({ expandedHeight: 72 });
    assert.equal(insideScroller.props.style.height, 72, "profile scroll content must not shift while scrolling");
  }
});

test("a header-only page reaches full travel in its own height", () => {
  const s = setup({ headerTravel: 48 });
  s.scroll(0); s.handlers.onBeginDrag(); s.scroll(24);
  const viewport = s.chrome.ChromePageViewport({ height: 48, overlap: 0, topInset: 24 });
  assert.equal(viewport.props.style[1].transform[0].translateY, 48);
  s.scroll(48);
  assert.equal(s.progress.value, 1);
  assert.equal(s.state.navigationProgress.value * 78, 48);
});

test("the navbar returns at the list end while the header stays hidden", () => {
  const s = setup();
  s.progress.value = 1;
  s.state.navigationProgress.value = 1;
  s.scroll(1000);
  assert.equal(s.state.navigationProgress.value, 1);
  assert.equal(s.state.navigationHidden, true);
  s.scroll(1368);
  assert.equal(s.state.navigationProgress.value, 0.5);
  s.scroll(1400);
  assert.equal(s.state.navigationProgress.value, 0);
  assert.equal(s.state.navigationHidden, false);
  assert.equal(s.state.hidden, true);
});

test("the shown navbar stays visible while reversing away from the bottom or appending rows", () => {
  const s = setup(); s.scroll(1200);
  s.progress.value = 1;
  s.state.navigationProgress.value = 1;
  s.handlers.onBeginDrag(scrollEvent(1200)); s.scroll(1400);
  assert.equal(s.state.navigationProgress.value, 0);
  s.scroll(1390); s.scroll(1360);
  assert.equal(s.state.navigationProgress.value, 0);
  s.scroll(1360, 2400);
  assert.equal(s.state.navigationProgress.value, 0);
  s.scroll(1370, 2400);
  assert.equal(s.state.navigationProgress.value, 10 / 78);
});

test("page tabs fully leave with the header and hidden buttons cannot intercept touches", () => {
  const s = setup(); s.progress.value = 0.5;
  const half = s.chrome.ChromeTabBar({ fullHide: true, children: "tabs" });
  assert.equal(half.props.children.props.style.opacity, 0.5);
  s.progress.value = 1; s.state.hidden = true;
  const tabs = s.chrome.ChromeTabBar({ fullHide: true, children: "tabs" });
  // Not clipped by their strip, which cut them off and left a gap under the header; ChromeFrame clips at the status bar.
  assert.equal(tabs.props.style.overflow, "visible");
  assert.equal(tabs.props.children.props.style.transform[0].translateY, -tabs.props.style.height);
  assert.equal(tabs.props.children.props.style.opacity, 0);
  assert.equal(tabs.props.pointerEvents, "none");
  assert.equal(tabs.props.accessibilityElementsHidden, true);
  assert.equal(tabs.props.importantForAccessibility, "no-hide-descendants");
});

test("floating controls receive the active offset and stay hidden during a drag and momentum", () => {
  const s = setup();
  s.scroll(300); assert.equal(s.state.offset.value, 300);
  s.handlers.onBeginDrag(); assert.equal(s.state.scrolling.value, 1);
  s.scroll(800); assert.equal(s.state.offset.value, 800);
  s.handlers.onEndDrag(); s.handlers.onMomentumBegin();
  assert.equal(s.state.scrolling.value, 1);
  s.handlers.onMomentumEnd(); assert.equal(s.state.scrolling.value, 0);
  s.handlers.onBeginDrag(); s.blur();
  assert.equal(s.state.scrolling.value, 0, "blur cannot leave another page's actions hidden");
  s.switchTab("Library"); assert.equal(s.state.offset.value, 0, "a fresh pane does not inherit the old back-to-top button");
});

test("a mounted inactive Episode Chat or feed cannot reset the focused pane's floating controls", () => {
  const s = setup(); s.scroll(600); s.handlers.onBeginDrag();
  const inactive = s.mountInactive();
  assert.equal(s.state.offset.value, 600);
  assert.equal(s.state.scrolling.value, 1);
  inactive.onBeginDrag();
  inactive.onScroll({ contentOffset: { y: 0 }, contentSize: { height: 2000 }, layoutMeasurement: { height: 600 } });
  inactive.onMomentumEnd();
  assert.equal(s.state.offset.value, 600);
  assert.equal(s.state.scrolling.value, 1);
});
