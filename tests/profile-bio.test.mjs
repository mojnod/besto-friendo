import assert from "node:assert/strict";
import test from "node:test";
import { jsxRuntime, loadModule } from "./helpers/chart-mocks.mjs";

function bio() {
  const state = [];
  let cursor = 0;
  const { ProfileBio } = loadModule("src/components/profile-bio.tsx", {
    react: { useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = value; }];
    } },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", Text: "Text", Pressable: "Button" },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), raised: () => ({}) },
    "./anilist-text": { AniListText: "Bio" },
  });
  function render() {
    cursor = 0;
    const tree = ProfileBio({ source: "Top 5 Anime\nTop 5 Manga", own: false });
    const [frame, control] = tree.props.children[1].props.children;
    const content = frame.props.children.props;
    return { frame: frame.props.style, content, button: control?.props };
  }
  function layout(height) {
    render().content.onLayout({ nativeEvent: { layout: { height } } });
    return render();
  }
  return { render, layout };
}

test("long bios measure at natural height while the preview stays clipped until explicitly expanded", () => {
  const { render, layout } = bio();
  for (const height of [1100, 1100, 1250, 980]) {
    const { frame, content, button } = layout(height);
    assert.equal(frame.height, 420);
    assert.equal(frame.overflow, "hidden");
    assert.equal(content.style.position, "absolute");
    assert.equal(content.style.bottom, undefined);
    assert.equal(content.style.height, undefined);
    assert.equal(content.style.maxHeight, undefined);
    assert.equal(button.accessibilityState.expanded, false);
  }
  render().button.onPress();
  assert.equal(render().frame.height, 980);
  assert.equal(layout(1240).frame.height, 1240);
  render().button.onPress();
  assert.equal(render().frame.height, 420);
  assert.equal(layout(1240).button.accessibilityLabel, "Read the whole bio");
});

test("short bios fit without an empty gap or toggle as images load or fail", () => {
  const { layout } = bio();
  assert.equal(layout(120).frame.height, 120);
  assert.equal(layout(420).button, undefined);
  assert.equal(layout(620).frame.height, 420);
  const short = layout(160);
  assert.equal(short.frame.height, 160);
  assert.equal(short.button, undefined);
});
