import test from "node:test";
import assert from "node:assert/strict";
import { jsxRuntime, loadModule, reactMock } from "./helpers/chart-mocks.mjs";

const collapse = loadModule("src/data/post-collapse.ts");
const { postCollapse, POST_COLLAPSED_HEIGHT: CUT, POST_COLLAPSE_SLACK: SLACK } = collapse;

test("only bodies well past the cut collapse, and expanding keeps the button for See less", () => {
  assert.deepEqual({ ...postCollapse(120, false) }, { maxHeight: undefined, button: false, clipped: false });
  assert.deepEqual({ ...postCollapse(CUT + SLACK, false) }, { maxHeight: undefined, button: false, clipped: false });
  assert.deepEqual({ ...postCollapse(CUT + SLACK + 1, false) }, { maxHeight: CUT, button: true, clipped: true });
  assert.deepEqual({ ...postCollapse(2000, true) }, { maxHeight: undefined, button: true, clipped: false });
  // Unmeasured: held just above the cut so a tall post never paints at full height, with no button yet.
  assert.deepEqual({ ...postCollapse(null, false) }, { maxHeight: CUT + SLACK, button: false, clipped: false });
  assert.deepEqual({ ...postCollapse(null, true) }, { maxHeight: undefined, button: false, clipped: false });
});

test("the post's own page never collapses", () => {
  for (const height of [null, 50, CUT + SLACK + 1, 5000]) for (const expanded of [false, true]) {
    assert.deepEqual({ ...postCollapse(height, expanded, true) }, { maxHeight: undefined, button: false, clipped: false });
  }
});

function renderBody(props) {
  const state = [];
  let cursor = 0;
  const module = loadModule("src/components/collapsible-post-body.tsx", {
    react: { ...reactMock, useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
      return [state[i], (value) => { state[i] = typeof value === "function" ? value(state[i]) : value; }];
    } },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "expo-linear-gradient": { LinearGradient: "Gradient" },
    "../data/languages": { useStrings: () => (text) => text },
    "../design/ui": { useUI: () => ({ c: { background: "#000000" } }) },
    "./anilist-text": { postLinkColor: () => "#3DB4F2" },
    "../data/chart-colors": loadModule("src/data/chart-colors.ts"),
    "../data/post-collapse": collapse,
  });
  const nodes = (node) => !node || typeof node !== "object" ? [] : Array.isArray(node) ? node.flatMap(nodes) : [node, ...nodes(node.props?.children)];
  return (override = {}) => { cursor = 0; return nodes(module.CollapsiblePostBody({ ...props, ...override })); };
}

test("a long feed body is clipped with a fade and toggles in place, remembered by post key", () => {
  const render = renderBody({ id: "activity:1", background: "#101010", children: "body" });
  const measure = (height) => render().find((node) => node.props.onLayout).props.onLayout({ nativeEvent: { layout: { height } } });
  const button = () => render().find((node) => node.type === "Pressable");
  assert.equal(button(), undefined);
  measure(CUT * 3);
  let nodes = render();
  assert.equal(nodes.find((node) => node.props.style?.overflow === "hidden").props.style.maxHeight, CUT);
  assert.deepEqual([...nodes.find((node) => node.type === "Gradient").props.colors], ["#10101000", "#101010"]);
  assert.equal(button().props.accessibilityRole, "button");
  assert.equal(button().props.accessibilityState.expanded, false);
  assert.equal(button().props.children.props.children, "See more");
  button().props.onPress();
  nodes = render();
  assert.ok(!nodes.some((node) => node.props.style?.overflow === "hidden" || node.type === "Gradient"));
  assert.equal(button().props.accessibilityState.expanded, true);
  assert.equal(button().props.children.props.children, "See less");
  // A remounted row for the same post starts open and at its known height.
  const again = renderBody({ id: "activity:1", background: "#101010", children: "body" })();
  assert.equal(again.find((node) => node.type === "Pressable").props.children.props.children, "See less");
  button().props.onPress();
  assert.equal(button().props.children.props.children, "See more");
});

test("short bodies and the detail screen render as before", () => {
  const render = renderBody({ id: "activity:2", background: "#101010", children: "body" });
  render().find((node) => node.props.onLayout).props.onLayout({ nativeEvent: { layout: { height: 200 } } });
  const nodes = render();
  assert.ok(!nodes.some((node) => node.type === "Pressable" || node.type === "Gradient" || node.props.style?.overflow === "hidden"));
  const detail = renderBody({ id: "activity:3", detail: true, children: "body" })();
  assert.ok(!detail.some((node) => node.type === "Pressable" || node.props.onLayout));
});
