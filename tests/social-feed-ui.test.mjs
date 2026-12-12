import test from "node:test";
import assert from "node:assert/strict";
import { jsxRuntime, loadModule, reactMock } from "./helpers/chart-mocks.mjs";

test("pull refresh bypasses cached activities and forum pages, normal navigation retains caching", async () => {
  const calls = [];
  const gql = async (_query, _variables, options) => {
    calls.push(options.cacheMs);
    return { Page: { pageInfo: { hasNextPage: false }, threads: [], activities: [] } };
  };
  const activity = loadModule("src/data/anilist/activity.ts", { "./client": { gql } });
  const forum = loadModule("src/data/anilist/forum.ts", { "./client": { gql }, "./activity": activity });
  for (const force of [false, true]) {
    await activity.fetchFeed("following", "all", 1, undefined, "42", undefined, force);
    await activity.fetchUserFeed("42", "text", 1, undefined, force);
    await forum.fetchForumFeed("global", { force });
  }
  assert.ok(calls.slice(0, 3).every(value => value !== 0));
  assert.deepEqual(calls.slice(3), [0, 0, 0]);
});

function renderComponent(file, name, props) {
  const state = [];
  let cursor = 0;
  const modules = {
    react: { ...reactMock, useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
      return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }];
    } },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { View: "View", Text: "Text", TextInput: "Input", Pressable: "Pressable", useWindowDimensions: () => ({ width: 360 }) },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), Icon: "Icon" },
    "../data/anilist/activity": { POST_MAX_LENGTH: 1000 },
    "./fade-image": { FadeImage: "Image" },
  };
  const Component = loadModule(file, modules)[name];
  function expand(node) {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(expand);
    if (typeof node.type === "function") return expand(node.type(node.props));
    return [node, ...expand(node.props.children)];
  }
  return () => { cursor = 0; return expand(Component(props)); };
}

test("a tall image in a feed retains its reserved space through loading and retry", () => {
  const render = renderComponent("src/components/anilist-text.tsx", "AniListText", {
    source: "img(https://example.org/tall.jpg)", fixedImages: true,
  });
  const picture = () => render().find(node => node.type === "Image").props;
  const height = picture().style.height;
  picture().onLoad({ source: { width: 100, height: 400 } });
  assert.equal(picture().style.height, height);
  picture().onError();
  assert.equal(picture().source.headers, undefined);
  picture().onError();
  const retry = render().find(node => node.props.accessibilityLabel === "Retry image");
  retry.props.onPress();
  assert.equal(picture().style.height, height);
  assert.equal(picture().source.uri, "https://example.org/tall.jpg");
  assert.equal(picture().source.headers, undefined);
});

test("Preview uses compact tools and keeps the counter and Post together in a wrapping row", () => {
  const render = renderComponent("src/components/post-composer.tsx", "PostComposer", { autoFocus: true });
  render().find(node => node.type === "Input").props.onChangeText("**bold**" + "x".repeat(900));
  const nodes = render();
  const preview = nodes.find(node => node.props.accessibilityLabel === "Preview");
  assert.equal(preview.props.children[1], false);
  const toolbar = nodes.find(node => node.props.style?.flexWrap === "wrap");
  const group = toolbar.props.children.at(-1);
  assert.equal(group.props.children.at(-1).props.accessibilityLabel, "Post");
  assert.equal(group.props.children[0].props.children, 92);
});
