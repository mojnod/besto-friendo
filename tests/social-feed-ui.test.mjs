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

function renderComponent(file, name, props, opened = []) {
  const state = [];
  let cursor = 0;
  const modules = {
    "../data/languages": { useStrings: () => text => text },
    "./translation": { Translatable: ({ children, source }) => children(source), DraftTranslation: "DraftTranslation", Attribution: "Attribution" },
    react: { ...reactMock, useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
      return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }];
    } },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { Linking: { openURL: async url => opened.push(url) }, View: "View", Text: "Text", TextInput: "Input", Pressable: "Pressable", useWindowDimensions: () => ({ width: 360 }), Platform: { OS: "android" } },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), Icon: "Icon" },
    "../data/anilist/activity": { POST_MAX_LENGTH: 1000 },
    "../data/youtube": loadModule("src/data/youtube.ts"),
    "./home-skeletons": { SkeletonBlock: "Skeleton" },
    "./fade-image": { FadeImage: "Image" },
    "../data/image-url": loadModule("src/data/image-url.ts"),
  };
  modules["./video-preview"] = loadModule("src/components/video-preview.tsx", modules);
  modules["./anilist-text"] = loadModule("src/components/anilist-text.tsx", modules);
  const Component = loadModule(file, modules)[name];
  function expand(node) {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(expand);
    if (typeof node.type === "function") return expand(node.type(node.props));
    return [node, ...expand(node.props.children)];
  }
  const render = () => { cursor = 0; return expand(Component(props)); };
  render.remount = () => { state.length = 0; return render(); };
  return render;
}

test("a tall feed image uses the height cap and keeps its measured space through retry", () => {
  const render = renderComponent("src/components/anilist-text.tsx", "AniListText", {
    source: "img(https://example.org/tall.jpg)",
  });
  const picture = () => render().find(node => node.type === "Image").props;
  picture().onLoad({ source: { width: 100, height: 400 } });
  assert.equal(picture().style.height, 480);
  picture().onError();
  assert.equal(picture().source.headers, undefined);
  assert.equal(picture().style.height, 480);
  picture().onError();
  assert.ok(!render().some(node => node.type === "Image" || node.type === "Pressable"));
});

test("failed linked images disappear without swallowing text or leaving filename fragments", () => {
  const url = "https://example.org/photo(1).png";
  for (const markup of [`img(${url})`, `![photo](${url})`, `[img(${url})](https://example.org/page)`]) {
    const render = renderComponent("src/components/anilist-text.tsx", "AniListText", { source: markup + " Caption" });
    for (let i = 0; i < 2; i++) {
      const picture = render().find(node => node.type === "Image").props;
      assert.equal(picture.source.uri, url);
      picture.onError();
    }
    const nodes = render();
    assert.ok(!nodes.some(node => node.type === "Image" || node.type === "Pressable"));
    assert.equal(nodes.filter(node => typeof node.props.children === "string").map(node => node.props.children).join("").trim(), "Caption");
  }
});

test("offscreen portraits reserve their natural height on remount and scale with the available width", () => {
  const props = { source: "img(https://example.org/portrait.jpg)", visible: false };
  const render = renderComponent("src/components/anilist-text.tsx", "AniListText", props);
  const picture = () => render().find(node => node.type === "Image").props;
  const width = picture().style.width;
  assert.equal(picture().priority, "low");
  picture().onLoad({ source: { width: 800, height: 1000 } });
  assert.equal(picture().style.height, width * 1.25);
  props.visible = true;
  const mounted = render.remount();
  assert.equal(mounted.find(node => node.type === "Image").props.style.height, width * 1.25);
  mounted[0].props.onLayout({ nativeEvent: { layout: { width: 240 } } });
  assert.equal(picture().style.height, 300);
  assert.equal(picture().contentFit, "contain");
});

test("landscape images and GIFs respect the author width and measured aspect ratio", () => {
  const render = renderComponent("src/components/anilist-text.tsx", "AniListText", { source: "img220(https://example.org/wide.gif)" });
  const picture = () => render().find(node => node.type === "Image").props;
  picture().onLoad({ source: { width: 600, height: 300 } });
  assert.equal(picture().style.width, 220);
  assert.equal(picture().style.height, 110);
});

test("discussion editors start on one line, preserve drafts while scrolling and fold after sending", async () => {
  const sent = [];
  const props = { placeholder: "Write a comment", compact: true, submitLabel: "Send", onSubmit: async text => sent.push(text) };
  const render = renderComponent("src/components/post-composer.tsx", "PostComposer", props);
  const control = name => render().find(node => node.props.accessibilityLabel === name)?.props;
  assert.equal(control("Format"), undefined);
  control(props.placeholder).onPress();
  control(props.placeholder).onChangeText("draft");
  assert.ok(control("Format"));
  props.scrolling = true;
  render();
  props.scrolling = false;
  assert.equal(control("Format"), undefined);
  control(props.placeholder).onPress();
  assert.equal(control(props.placeholder).value, "draft");
  control("Send").onPress();
  await new Promise(setImmediate);
  assert.deepEqual(sent, ["draft"]);
  assert.equal(control("Format"), undefined);
});

test("a translated preview is editable, restores the exact draft and never submits by itself", async () => {
  const sent = [];
  const render = renderComponent("src/components/post-composer.tsx", "PostComposer", {
    autoFocus: true, placeholder: "Draft", onSubmit: async text => sent.push(text),
  });
  const input = () => render().find(node => node.type === "Input").props;
  const translate = () => render().find(node => node.type === "DraftTranslation").props;
  const draft = "  Esta es **mi historia**  ";
  input().onChangeText(draft);
  assert.equal(translate().text, draft);
  translate().adopt("This is **my story**", "es");
  assert.equal(input().value, "This is **my story**");
  input().onChangeText("my edit");
  render().find(node => node.type === "Pressable" && node.props.children?.props.children === "Restore draft").props.onPress();
  assert.equal(input().value, draft);
  translate().adopt("My story", "es");
  input().onChangeText("Final edit");
  assert.deepEqual(sent, []);
  render().find(node => node.props.accessibilityLabel === "Post").props.onPress();
  await new Promise(setImmediate);
  assert.deepEqual(sent, ["Final edit"]);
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

test("YouTube markup, links, Shorts and timestamps open externally even if the thumbnail fails", () => {
  for (const [source, destination] of [
    ["youtube(aBCdef-123_)", "https://youtu.be/aBCdef-123_"],
    ["youtube(https://youtu.be/aBCdef-123_?t=13)", "https://youtu.be/aBCdef-123_?t=13"],
    ["https://www.youtube.com/watch?list=xyz&v=aBCdef-123_", "https://www.youtube.com/watch?list=xyz&v=aBCdef-123_"],
    ["[Clip](https://youtube.com/shorts/aBCdef-123_)", "https://youtube.com/shorts/aBCdef-123_"],
  ]) {
    const opened = [];
    const render = renderComponent("src/components/anilist-text.tsx", "AniListText", { source }, opened);
    const image = render().find(node => node.type === "Image");
    assert.equal(image.props.source.uri, "https://i.ytimg.com/vi/aBCdef-123_/hqdefault.jpg");
    image.props.onError();
    const fallback = render();
    assert.equal(fallback.some(node => node.type === "Image"), false);
    const button = fallback.find(node => node.type === "Pressable");
    assert.equal(button.props.style({ pressed: false }).aspectRatio, 16 / 9);
    button.props.onPress();
    assert.deepEqual(opened, [destination]);
  }
});

test("channels, other hosts and hidden spoilers make no thumbnail requests", () => {
  for (const source of ["https://youtube.com/@anilist", "https://youtube.com.example/watch?v=aBCdef-123_", "~!youtube(aBCdef-123_)!~", "https://youtube.com/watch?v=short"]) {
    const render = renderComponent("src/components/anilist-text.tsx", "AniListText", { source });
    assert.equal(render().some(node => node.type === "Image"), false);
  }
});

test("a pasted YouTube URL enables the composer's shared preview", () => {
  const render = renderComponent("src/components/post-composer.tsx", "PostComposer", { autoFocus: true });
  render().find(node => node.type === "Input").props.onChangeText("https://youtu.be/aBCdef-123_");
  render().find(node => node.props.accessibilityLabel === "Preview").props.onPress();
  assert.ok(render().some(node => node.props.accessibilityLabel === "Play YouTube video"));
});
