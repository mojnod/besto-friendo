import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime, textsOf } from "./helpers/chart-mocks.mjs";

const nodes = tree => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];
const { RecommendationCard } = loadModule("src/components/recommendation-rail.tsx", {
  "react/jsx-runtime": jsxRuntime, "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
  "../design/ui": { Icon: "Icon", useUI: () => ({ c: { surface: "#19191B", glass: "#FFFFFF0A" }, s: {} }), raised: (c) => ({ backgroundColor: c.glass ?? c.surface }) },
});
const render = (item, popup = false) => RecommendationCard({ popup, item: { anime: { id: 1, title: "A show" }, reasons: [], confidence: "good", personalized: true, ...item }, busy: false, disabled: false, onOpen() {}, onAction() {} });

test("recommendation cards show the match and reasons without a group average", () => {
  for (const item of [{ personaAverage: { average: 7.9, raters: 28 } }, {}, { personalized: false, personaAverage: { average: 8, raters: 28 } }]) {
    const tree = render(item), texts = textsOf(tree);
    assert.ok(texts.includes("good match"));
    assert.equal(texts.some(text => /Group Avg|7\.90/.test(text)), false);
    assert.equal(nodes(tree).some(node => node.props?.accessibilityLabel?.startsWith("Your Persona group average")), false);
  }
});

test("Search recommendations use a solid surface while Home keeps the glass fill", () => {
  assert.equal(render({}, true).props.style.backgroundColor, "#19191B");
  assert.equal(render({}).props.style.backgroundColor, "#FFFFFF0A");
});
