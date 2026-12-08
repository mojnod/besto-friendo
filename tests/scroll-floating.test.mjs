import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime } from "./helpers/chart-mocks.mjs";

/** Where the action sits above the screen's bottom edge: its resting place less the slide that follows the navbar. */
const shownBottom = tree => tree.props.style[0].bottom - tree.props.style[1].transform[0].translateY;
const nodes = tree => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];

function setup(file, { reduced = false, inset = 24 } = {}) {
  let index = 0, effects = [], reactions = [];
  const slots = [], listeners = {}, seeks = [], timings = [];
  let tops = 0, stateUpdates = 0;
  const chrome = { offset: { value: 0 }, scrolling: { value: 0 }, navigationProgress: { value: 0 }, scrollToTop: () => { tops++; chrome.navigationProgress.value = 0; } };
  const slot = create => { const i = index++; return slots[i] ?? (slots[i] = create()); };
  const effect = (fn, deps) => {
    const cell = slot(() => ({}));
    if (!cell.deps || deps.some((value, i) => value !== cell.deps[i])) {
      effects.push(() => { cell.cleanup?.(); cell.cleanup = fn(); }); cell.deps = deps;
    }
  };
  const react = {
    useState: initial => { const cell = slot(() => ({ value: initial })); return [cell.value, value => { stateUpdates++; cell.value = value; }]; },
    useRef: current => slot(() => ({ current })),
    useMemo: (fn, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((v, i) => v !== cell.deps[i])) { cell.value = fn(); cell.deps = deps; } return cell.value; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const modules = {
    react, "react/jsx-runtime": jsxRuntime,
    "react-native": { Pressable: "Pressable", Text: "Text", View: "View", PanResponder: { create: panHandlers => ({ panHandlers }) }, Keyboard: { addListener: (event, fn) => { listeners[event] = fn; return { remove() {} }; } } },
    "react-native-reanimated": { __esModule: true, default: { View: "AnimatedView" },
      useSharedValue: value => slot(() => ({ value })),
      useAnimatedStyle: fn => fn(), useAnimatedReaction: (prepare, react) => reactions.push(() => react(prepare(), undefined)),
      withTiming: (value, options) => { timings.push(options); return value; } },
    "react-native-worklets": { scheduleOnRN: (fn, ...args) => fn(...args) },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: inset }) },
    "../design/ui": { useUI: () => ({ c: {} }), Icon: "Icon" },
    "../design/scroll-chrome": { useScrollChromeActions: () => chrome },
    "../design/motion": { useReducedMotion: () => reduced },
    "./main-tab-bar": { MAIN_TAB_BAR_HEIGHT: 54 },
  };
  const exports = loadModule(file, modules);
  return { chrome, seeks, timings, listeners, get tops() { return tops; },
    get stateUpdates() { return stateUpdates; },
    render(name, props) { index = 0; effects = []; reactions = []; const tree = exports[name](props); effects.forEach(fn => fn()); reactions.forEach(fn => fn()); return tree; },
    flush() { reactions.forEach(fn => fn()); },
    unmount() { slots.forEach(cell => cell.cleanup?.()); },
  };
}

test("floating actions fade during dragging/coasting, restore at rest and cannot intercept touches while hidden", () => {
  const s = setup("src/components/scroll-floating.tsx");
  const render = () => s.render("ScrollFloating", { children: "action" });
  let tree = render();
  assert.equal(shownBottom(tree), 24 + 16 + 54);
  assert.equal(tree.props.style[1].opacity, 1);
  s.chrome.scrolling.value = 1; s.flush(); tree = render();
  assert.equal(tree.props.style[1].opacity, 0);
  assert.equal(tree.props.pointerEvents, "none");
  assert.equal(tree.props.accessibilityElementsHidden, true);
  assert.equal(tree.props.importantForAccessibility, "no-hide-descendants");
  s.chrome.navigationProgress.value = 1; s.chrome.scrolling.value = 0; s.flush(); tree = render();
  assert.equal(shownBottom(tree), 24 + 16, "the action follows the hidden navbar to the corner");
  assert.equal(tree.props.style[1].bottom, undefined, "it moves by transform, so scrolling never re-runs layout");
  assert.equal(tree.props.style[1].opacity, 1);
  assert.equal(tree.props.pointerEvents, "box-none");
  s.listeners.keyboardDidShow(); tree = render(); tree = render();
  assert.equal(tree.props.pointerEvents, "none");
  assert.equal(tree.props.style[1].opacity, 0);
});

test("back to top needs a substantial offset and uses the focused page's registered action", () => {
  const s = setup("src/components/scroll-floating.tsx");
  const back = s.render("BackToTop", { bottom: 76 });
  assert.equal(back.props.bottom, 76);
  assert.equal(back.props.minOffset, 480);
  const button = nodes(back).find(node => node.props?.accessibilityLabel === "Back to top");
  s.chrome.navigationProgress.value = 1;
  button.props.onPress();
  assert.equal(s.tops, 1);
  assert.equal(s.chrome.navigationProgress.value, 0);
  const render = () => s.render("ScrollFloating", { minOffset: 480 });
  render(); let tree = render(); assert.equal(tree.props.pointerEvents, "none");
  s.chrome.offset.value = 600; s.flush(); tree = render();
  assert.equal(tree.props.pointerEvents, "box-none");
  s.chrome.offset.value = 0; s.flush(); tree = render();
  assert.equal(tree.props.pointerEvents, "none");
});

test("reduced motion makes floating controls settle immediately", () => {
  const s = setup("src/components/scroll-floating.tsx", { reduced: true });
  s.render("ScrollFloating", {});
  s.chrome.scrolling.value = 1; s.render("ScrollFloating", {});
  assert.ok(s.timings.every(options => options.duration === 0));
});

test("a button placed above Chat's composer does not reserve the navbar space twice", () => {
  const s = setup("src/components/scroll-floating.tsx");
  for (const value of [0, 0.5, 1]) {
    s.chrome.navigationProgress.value = value;
    const tree = s.render("ScrollFloating", { reserveNavigation: false });
    assert.equal(shownBottom(tree), 24 + 16);
  }
});

function fastScroll(options = {}) {
  const s = setup("src/components/library-fast-scroll.tsx", options);
  let props = { count: 208, contentHeight: 10000, viewportHeight: 600, onSeek: offset => s.seeks.push(offset) };
  const render = () => s.render("LibraryFastScroll", props);
  render().props.onLayout({ nativeEvent: { layout: { height: 502 } } });
  const thumb = () => nodes(render()).find(node => node.props?.accessibilityLabel === "Library quick scroll");
  return { ...s, get tops() { return s.tops; }, get stateUpdates() { return s.stateUpdates; }, render, thumb, update: next => { props = { ...props, ...next }; } };
}

test("Library scrubbing seeks across the entire measured list, clamps ends and restores navigation at top", () => {
  const s = fastScroll();
  const thumb = s.thumb();
  assert.equal(thumb.props.onStartShouldSetPanResponder(), true);
  thumb.props.onPanResponderGrant();
  assert.equal(s.chrome.scrolling.value, 1);
  assert.equal(s.chrome.navigationProgress.value, 0, "grabbing the thumb keeps the current navbar position");
  thumb.props.onPanResponderMove({}, { dy: 200 });
  assert.equal(s.seeks.at(-1), 4700, "half of the 400px thumb travel seeks halfway through 9400px of content");
  assert.equal(s.chrome.offset.value, 0, "scrubbing must not synthesize scroll acknowledgements");
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 200);
  thumb.props.onPanResponderMove({}, { dy: 1000 });
  assert.equal(s.seeks.at(-1), 9400);
  thumb.props.onPanResponderMove({}, { dy: -1000 });
  assert.equal(s.seeks.at(-1), 0);
  assert.equal(s.tops, 1);
  thumb.props.onPanResponderRelease();
  assert.equal(s.chrome.scrolling.value, 0);
  assert.equal(s.chrome.navigationProgress.value, 0);
});

test("Library scrubbing starts at the current position and keeps a live responder as native height estimates change", () => {
  const s = fastScroll(); s.chrome.offset.value = 4700;
  let thumb = s.thumb();
  assert.equal(thumb.props.style[1].transform[0].translateY, 200);
  thumb.props.onPanResponderGrant();
  const move = thumb.props.onPanResponderMove;
  s.update({ contentHeight: 12600 }); thumb = s.thumb();
  assert.equal(thumb.props.onPanResponderMove, move);
  thumb.props.onPanResponderMove({}, { dy: 100 });
  assert.equal(s.seeks.at(-1), 9000, "the original grab fraction plus a quarter track uses the latest measured range");
  thumb.props.onPanResponderTerminate();
  assert.equal(s.chrome.scrolling.value, 0);
  thumb.props.onPanResponderMove({}, { dy: 200 });
  assert.equal(s.seeks.at(-1), 9000, "terminated gestures cannot move the list");
});

test("Library quick scroll uses the space released by the navbar and keeps its track fixed during a held drag", () => {
  const s = fastScroll();
  s.chrome.offset.value = 9400;
  const track = s.render();
  assert.equal(track.props.style.bottom, 128 + 24, "only Back to top plus an 8dp gap is permanently reserved");
  for (const [progress, expectedTravel] of [[0, 400], [0.5, 427], [1, 454]]) {
    s.chrome.navigationProgress.value = progress;
    assert.equal(s.thumb().props.style[1].transform[0].translateY, expectedTravel);
    assert.equal(s.render().props.style.bottom, track.props.style.bottom, "navbar animation never resizes the gesture viewport");
  }
  s.chrome.navigationProgress.value = 0;
  s.chrome.offset.value = 4700;
  const thumb = s.thumb();
  thumb.props.onPanResponderGrant();
  s.chrome.navigationProgress.value = 1;
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 200, "a held thumb never moves on its own as navigation settles");
  thumb.props.onPanResponderMove({}, { dy: 100 });
  assert.equal(s.seeks.at(-1), 7050);
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 300);
  thumb.props.onPanResponderRelease();
});

test("Library thumb follows the drag despite delayed scroll events and changing content estimates", () => {
  const s = fastScroll(); s.chrome.offset.value = 4700;
  let thumb = s.thumb(); thumb.props.onPanResponderGrant();
  thumb.props.onPanResponderMove({}, { dy: 100 });
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 300);
  s.chrome.offset.value = 4800; // The list acknowledges an older position after the next seek.
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 300);
  s.update({ contentHeight: 12600 });
  thumb = s.thumb();
  assert.equal(thumb.props.style[1].transform[0].translateY, 300, "native height corrections cannot move a held thumb");
  assert.equal(nodes(s.render()).some(node => node.type === "Text"), false, "no percentage popup is rendered");
  s.chrome.offset.value = 9000;
  thumb.props.onPanResponderRelease();
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 300, "the thumb hands back to the acknowledged list position");
});

test("normal Library scrolling uses shared values without percentage reactions or React state updates", () => {
  const s = fastScroll();
  const updates = s.stateUpdates;
  s.chrome.offset.value = 2350;
  s.flush();
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 100);
  s.chrome.offset.value = 4700;
  s.flush();
  assert.equal(s.thumb().props.style[1].transform[0].translateY, 200);
  assert.equal(s.stateUpdates, updates, "scroll ticks cannot cross to React state");
  s.update({ contentHeight: 12600 }); s.render();
  assert.ok(s.timings.some(options => options.duration === 160), "native content estimate corrections are eased");
});

test("quick scroll hides for small collections, collapsed/short content and very short viewports", () => {
  const s = fastScroll();
  for (const next of [{ count: 20 }, { count: 208, contentHeight: 650 }, { contentHeight: 0 }, { viewportHeight: 0 }]) {
    s.update(next); assert.equal(s.thumb(), undefined);
  }
  s.update({ viewportHeight: 600, contentHeight: 10000 });
  s.render().props.onLayout({ nativeEvent: { layout: { height: 40 } } });
  assert.equal(s.thumb(), undefined);
});

test("screen reader actions move Library in bounded steps and layout changes or unmounts cancel drags", () => {
  const s = fastScroll();
  let thumb = s.thumb();
  thumb.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } });
  assert.equal(s.seeks.at(-1), 940);
  thumb.props.onAccessibilityAction({ nativeEvent: { actionName: "decrement" } });
  assert.equal(s.seeks.at(-1), 0);
  assert.equal(s.tops, 1);
  thumb.props.onPanResponderGrant();
  s.update({ viewportHeight: 500 }); s.render();
  assert.equal(s.chrome.scrolling.value, 0);
  thumb = s.thumb(); thumb.props.onPanResponderGrant();
  s.unmount();
  assert.equal(s.chrome.scrolling.value, 0);
});
