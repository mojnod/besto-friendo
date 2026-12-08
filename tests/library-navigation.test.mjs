import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, reactMock, jsxRuntime, chromeBlurMock } from "./helpers/chart-mocks.mjs";

/** The navigator's tabBar returns the TabBar component; render it to see the navbar it draws. */
const renderBar = (tabs, props) => { const tree = tabs.props.tabBar(props); return tree.type(tree.props); };
const nodes = tree => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];

test("Library shares the tab navigator and animated bar, with the same navigation and reselect actions", () => {
  const navigated = [];
  let reselected = 0;
  let visibilityReads = 0;
  const chrome = { navigationProgress: { value: 0 }, navigationHidden: false, scrollToTop: () => { reselected++; } };
  const shared = loadModule("src/components/main-tab-bar.tsx", { "../design/chrome-blur": chromeBlurMock });
  const Tabs = Object.assign(() => null, { Screen: "TabScreen" });
  const modules = {
    "react": reactMock, "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", StyleSheet: { hairlineWidth: 0.5, absoluteFill: {} } },
    "react-native-reanimated": { __esModule: true, default: { View: "AnimatedView" }, useAnimatedStyle: (fn) => fn() },
    "expo-router/js-tabs": { Tabs }, "expo-router": { useFocusEffect: () => {} },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 24 }) },
    "../../design/ui": { useUI: () => ({ c: {} }) },
    "./chrome-blur": chromeBlurMock, "../design/chrome-blur": chromeBlurMock, "../../design/chrome-blur": chromeBlurMock,
    "../../design/scroll-chrome": { ScrollChromeProvider: "ScrollChromeProvider", useScrollChromeActions: () => chrome, useScrollChromeState: () => { visibilityReads++; return chrome; } },
    "../../components/main-tab-bar": shared,
    "../../components/scroll-floating": { BackToTop: "BackToTop" },
  };
  const { default: Layout } = loadModule("src/app/(tabs)/_layout.tsx", modules);
  // Layout -> ScrollChromeProvider -> ChromeBlurProvider -> the inner layout.
  const component = Layout().props.children.props.children;
  const tabs = nodes(component.type()).find(node => node.type === Tabs);
  assert.equal(visibilityReads, 0, "the tab navigator does not subscribe to scroll visibility changes");
  const routes = nodes(tabs).filter(node => node.type === "TabScreen");
  const library = routes.find(node => node.props.name === "library");
  assert.ok(library, "Library is a registered tab alongside Home and Socials");
  assert.equal(library.props.options.headerShown, false, "Library draws its own header");
  assert.equal(library.props.options.href, undefined, "Library is visible in the navbar");
  const state = { index: 2, routes: shared.destinations.map(({ name }) => ({ name })) };
  const barTree = renderBar(tabs, { state, navigation: { getState: () => state, navigate: name => navigated.push(name) } });
  const overlay = nodes(barTree).find(node => node.type?.name === "NavigationBar");
  const bar = overlay.type(overlay.props);
  assert.equal(visibilityReads, 1, "only the small navigation overlay subscribes to visibility");
  assert.ok(!nodes(barTree).some(node => node.type === "BackToTop"), "Library places its own button above Add");
  const homeBar = renderBar(tabs, { state: { ...state, index: 0 }, navigation: { navigate() {} } });
  assert.ok(nodes(homeBar).some(node => node.type === "BackToTop"));
  const navigation = nodes(bar).find(node => node.type === shared.MainTabBar);
  assert.equal(navigation.props.selected, "library");
  assert.equal(bar.props.style[0].height, shared.MAIN_TAB_BAR_HEIGHT + 24);
  const [inset, slidingBar] = bar.props.children;
  assert.equal(inset.props.style.height, 24);
  assert.equal(slidingBar.props.style[1].transform[0].translateY, 0);
  navigation.props.onNavigate("library");
  navigation.props.onNavigate("index");
  assert.equal(reselected, 1);
  assert.deepEqual(navigated, ["index"]);
  chrome.navigationProgress.value = 1; chrome.navigationHidden = true;
  const hiddenTabs = nodes(component.type()).find(node => node.type === Tabs);
  const hiddenOverlay = nodes(renderBar(hiddenTabs, { state, navigation: { navigate() {} } })).find(node => node.type?.name === "NavigationBar");
  const hiddenBar = hiddenOverlay.type(hiddenOverlay.props);
  assert.equal(hiddenBar.props.children[1].props.style[1].transform[0].translateY, shared.MAIN_TAB_BAR_HEIGHT + 24);
  assert.equal(hiddenBar.props.children[0].props.style.height, 24, "the safe area stays in place until the whole bar has faded");
  assert.equal(hiddenBar.props.style[1].opacity, 0);
  assert.equal(hiddenBar.props.pointerEvents, "none");
  assert.equal(hiddenBar.props.accessibilityElementsHidden, true);
  assert.equal(hiddenBar.props.importantForAccessibility, "no-hide-descendants");
  const staleTree = renderBar(tabs, { state: { ...state, index: 0 }, navigation: { getState: () => state, navigate: name => navigated.push(name) } });
  const staleOverlay = nodes(staleTree).find(node => node.type?.name === "NavigationBar");
  staleOverlay.props.onNavigate("index");
  assert.deepEqual(navigated, ["index", "index"], "rapid taps use the navigator's live route instead of stale visual selection");
  assert.equal(reselected, 1);
});

test("Library and older Log links retain their requested library status", () => {
  const router = { useLocalSearchParams: () => ({ status: "planned" }), Redirect: "Redirect" };
  const modules = { "expo-router": router, "react/jsx-runtime": jsxRuntime, "../../components/library-grid": { LibraryGrid: "LibraryGrid" }, "../../design/chrome-blur": chromeBlurMock };
  // The page sits in the navbar's blur target; the grid inside it is what carries the status.
  const target = loadModule("src/app/(tabs)/library.tsx", modules).default();
  assert.equal(target.type, "ChromeBlurTarget");
  const library = target.props.children;
  assert.equal(library.type, "LibraryGrid");
  assert.equal(library.props.initialStatus, "planned");
  const legacy = loadModule("src/app/(tabs)/log.tsx", modules).default();
  assert.equal(legacy.type, "Redirect");
  assert.equal(legacy.props.href.pathname, "/library");
  assert.equal(legacy.props.href.params.status, "planned");
});
