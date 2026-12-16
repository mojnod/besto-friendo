import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime, reactMock, textsOf } from "./helpers/chart-mocks.mjs";

function setup() {
  const choices = { showPosterScores: true, showPosterStatuses: true };
  const myTitle = loadModule("src/data/my-title.ts");
  const components = loadModule("src/components/my-title-tag.tsx", {
    react: reactMock, "react/jsx-runtime": jsxRuntime, "react-native": { Text: "Text", View: "View" },
    "expo-linear-gradient": { LinearGradient: "Gradient" },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }) },
    "../data/my-title": myTitle,
    "../data/score-format": loadModule("src/data/score-format.ts"),
    "../data/app-data": { useLibraryData: () => ({ library: [{ id: 1, status: "watching", score: 8.7 }] }) },
    "../data/use-page-preference": { usePagePreference: key => [choices[key], () => {}] },
  });
  const render = node => {
    if (!node || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map(render);
    if (typeof node.type === "function") return render(node.type(node.props));
    return { ...node, props: { ...node.props, children: render(node.props.children) } };
  };
  return { choices, components, render };
}

test("personal poster score and status badges can be hidden independently in both grid variants", () => {
  const s = setup();
  for (const component of [() => s.components.MyTitleColumn({ mine: { score: 8.7, status: "watching" } }), () => s.components.MyTitleOverlay({ animeId: 1 })]) {
    for (const [score, status, expected] of [[true, true, ["8.7", "Watching"]], [false, true, ["Watching"]], [true, false, ["8.7"]], [false, false, []]]) {
      s.choices.showPosterScores = score; s.choices.showPosterStatuses = status;
      const tree = s.render(component());
      assert.deepEqual(textsOf(tree), expected);
      if (!score && !status) assert.equal(tree, null, "no empty dark gradient remains on the poster");
    }
  }
});

test("poster settings leave a normal list row's personal status and score intact", () => {
  const s = setup(); s.choices.showPosterScores = false; s.choices.showPosterStatuses = false;
  const tree = s.render(s.components.MyTitleLine({ mine: { score: 8.7, status: "watching" } }));
  assert.deepEqual(textsOf(tree), ["Watching · You rated 8.7"]);
});
