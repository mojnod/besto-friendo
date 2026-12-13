import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime, reactMock, chromeBlurMock } from "./helpers/chart-mocks.mjs";
chromeBlurMock.setChromeBlurPaused = () => {};

const nodes = tree => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];

test("a swipe uses only transforms and commits the tab after the pager settles", () => {
  const handlers = {}, completions = [], choices = [];
  const gesture = new Proxy({}, { get: (_, name) => (arg) => { handlers[name] = arg; return gesture; } });
  const { useSwipeTabMotion } = loadModule("src/design/swipe-tab-motion.ts", {
    react: { ...reactMock, useLayoutEffect: fn => fn() },
    "react-native-gesture-handler": { Gesture: { Pan: () => gesture } },
    "react-native-reanimated": { useSharedValue: value => ({ value }), useAnimatedStyle: fn => fn, cancelAnimation() {}, Easing: { out: fn => fn }, withTiming: (value, _options, finish) => { if (finish) completions.push(finish); return value; } },
    "react-native-worklets": { scheduleOnRN: (fn, ...args) => fn(...args) },
    "./drag-lock": { pagerBlocked: () => false },
    "./motion": { useReducedMotion: () => false },
    "./chrome-blur": chromeBlurMock, "../design/chrome-blur": chromeBlurMock, "../../design/chrome-blur": chromeBlurMock,
    "./use-event-callback": { useEventCallback: fn => fn },
  });
  const motion = useSwipeTabMotion(1, 4, 400, next => choices.push(next));
  handlers.onStart();
  handlers.onUpdate({ translationX: -100 });
  assert.equal(motion.pageStyle().transform[0].translateX, -500);
  const underline = motion.indicatorStyle();
  assert.equal(underline.width, undefined);
  assert.equal(underline.transform[0].translateX, 112.5);
  assert.equal(underline.transform[1].scaleX, 1.25);
  handlers.onEnd({ translationX: -100, velocityX: -240 }, true);
  handlers.onFinalize({}, true);
  assert.deepEqual(choices, []);
  completions.shift()(true);
  assert.deepEqual(choices, [2]);
  assert.equal(motion.pageStyle().transform[0].translateX, -800);
  assert.equal(motion.indicatorStyle().transform[0].translateX, 200);
  assert.equal(motion.indicatorStyle().transform[1].scaleX, 1);

  handlers.onStart(); handlers.onUpdate({ translationX: 70 });
  handlers.onEnd({ translationX: 70, velocityX: 500 }, false);
  handlers.onFinalize({}, false);
  completions.shift()(true);
  assert.equal(motion.pageStyle().transform[0].translateX, -800);
  assert.deepEqual(choices, [2, 2], "a cancelled swipe settles on the existing tab");
});

test("navbar artwork highlights the tapped tab before navigation, then follows the navigator, without replacing images", () => {
  // A one-component React: useState keeps its value between renders, useLayoutEffect runs when its deps change.
  let state, stateSet = false, lastDeps;
  const react = {
    ...reactMock,
    useState: (initial) => { if (!stateSet) { state = initial; stateSet = true; } return [state, (next) => { state = next; }]; },
    useLayoutEffect: (fn, deps) => { if (!lastDeps || deps.some((dep, index) => dep !== lastDeps[index])) { lastDeps = deps; fn(); } },
  };
  const { MainTabBar } = loadModule("src/components/main-tab-bar.tsx", {
    "../design/chrome-blur": chromeBlurMock,
    "../design/haptics": { haptic() {} },
    react,
    "react/jsx-runtime": jsxRuntime,
    "react-native": { Pressable: "Pressable", View: "View" },
    "expo-image": { Image: "Image" },
    "../design/chrome-icons": { CHROME_ICON_SOURCES: new Proxy({}, { get: (_, name) => name }) },
    "../data/languages": { useStrings: () => text => text },
    "../design/ui": { useUI: () => ({ c: { text: "white", accent: "gold" } }) },
  });
  let tappedBeforeNavigate;
  const render = (selected) => MainTabBar({ selected, onNavigate: () => { tappedBeforeNavigate = state; } });
  const layers = (tree) => {
    const clipped = nodes(tree).filter((node) => node.type === "View" && node.props.style?.[0]?.overflow === "hidden");
    assert.equal(clipped.length, 1, "one clipped slot shows the selected icon");
    const slot = clipped[0];
    const strip = nodes(slot.props.children).find((node) => node.type === "View" && node.props.style?.[0]?.width === "500%");
    return { slot: slot.props.style[1].left, strip: strip.props.style[1].left, width: slot.props.style[0].width };
  };

  let tree = render("index");
  assert.deepEqual(layers(tree), { slot: "0%", strip: "0%", width: "20%" });
  const images = nodes(tree).filter((node) => node.type === "Image");
  assert.equal(images.length, 10, "active and inactive artwork is already mounted for all five tabs");

  nodes(tree).filter((node) => node.type === "Pressable")[2].props.onPress();
  assert.equal(tappedBeforeNavigate, 2, "the tap is recorded before navigation starts");
  tree = render("index");
  assert.deepEqual(layers(tree), { slot: "40%", strip: "-200%", width: "20%" }, "Library lights up before the navigator answers");
  assert.equal(nodes(tree).filter((node) => node.type === "Image").length, 10, "no artwork is added or removed");

  tree = render("library");
  assert.equal(state, null, "the navigator's answer replaces the tap");
  assert.deepEqual(layers(tree), { slot: "40%", strip: "-200%", width: "20%" });
  tree = render("library");
  assert.deepEqual(layers(tree), { slot: "40%", strip: "-200%", width: "20%" }, "a later re-render keeps Library lit");

  nodes(tree).filter((node) => node.type === "Pressable")[0].props.onPress();
  tree = render("library");
  assert.deepEqual(layers(tree), { slot: "0%", strip: "0%", width: "20%" }, "rapid repeated taps move the same selected slot");
});

test("rapid swipes accumulate destinations and ignore delayed renders and completions", () => {
  const handlers = {}, completions = [], choices = [], values = [], refs = [];
  const gesture = new Proxy({}, { get: (_, name) => arg => { handlers[name] = arg; return gesture; } });
  let sharedIndex, refIndex;
  const { useSwipeTabMotion } = loadModule("src/design/swipe-tab-motion.ts", {
    react: { ...reactMock, useLayoutEffect: fn => fn(), useRef: initial => refs[refIndex++] ??= { current: initial } },
    "react-native-gesture-handler": { Gesture: { Pan: () => gesture } },
    "react-native-reanimated": {
      useSharedValue: value => values[sharedIndex++] ??= { value },
      useAnimatedStyle: fn => fn, cancelAnimation() {}, Easing: { out: fn => fn },
      withTiming: (value, _options, finish) => {
        if (!finish) return value;
        // Leave the page where the finger released it until the test finishes the slide.
        const position = values[0];
        completions.push(done => { if (done) position.value = value; finish(done); });
        return position.value;
      },
    },
    "react-native-worklets": { scheduleOnRN: (fn, ...args) => fn(...args) },
    "./drag-lock": { pagerBlocked: () => false },
    "./motion": { useReducedMotion: () => false },
    "./chrome-blur": chromeBlurMock,
    "./use-event-callback": { useEventCallback: fn => fn },
  });
  function RenderPager(index) {
    sharedIndex = refIndex = 0;
    return useSwipeTabMotion(index, 4, 400, next => choices.push(next));
  }
  function flick(translationX) {
    handlers.onStart();
    handlers.onUpdate({ translationX });
    handlers.onEnd({ translationX, velocityX: translationX * 20 }, true);
    handlers.onFinalize({}, true);
  }
  let pager = RenderPager(0);
  flick(-40);
  flick(-40);
  completions.shift()(false);
  completions.shift()(true);
  assert.deepEqual(choices, [2], "two fast flicks cross two tabs even before halfway");
  flick(-40);
  pager = RenderPager(2);
  assert.equal(completions.length, 1, "the delayed render of tab 2 cannot restart its animation");
  completions.shift()(true);
  assert.deepEqual(choices, [2, 3]);
  assert.equal(pager.pageStyle().transform[0].translateX, -1200);
  pager = RenderPager(3);
  flick(40);
  flick(-40);
  completions.shift()(false);
  completions.shift()(true);
  assert.equal(choices.at(-1), 3, "a quick reversal returns to the same tab");
  flick(40);
  pager.moveTo(0, false);
  completions.shift()(false);
  assert.equal(Math.abs(pager.pageStyle().transform[0].translateX), 0, "a tap overrides an unfinished swipe");
  RenderPager(0);
  RenderPager(1);
  completions.shift()(true);
  assert.equal(pager.pageStyle().transform[0].translateX, -400, "outside navigation can still select a tab");
});
