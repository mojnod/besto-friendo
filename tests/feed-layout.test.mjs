import test from "node:test";
import assert from "node:assert/strict";
import { jsxRuntime, loadModule, reactMock, reactNativeMock } from "./helpers/chart-mocks.mjs";

const { feedLayout } = loadModule("src/design/feed-layout.ts");

test("feed stays centered, then shares the display with replies on wide screens", () => {
  for (const width of [320, 390, 619, 620, 719, 720, 841, 1024, 1440]) {
    const single = feedLayout(width, false);
    assert.equal(single.gutter * 2 + single.column, width);
    assert.equal(single.column, Math.min(width, 620));
    const open = feedLayout(width, true);
    assert.equal(open.split, width >= 720);
    if (!open.split) assert.deepEqual(open, single);
    else {
      assert.equal(open.gutter * 2 + open.column * 2, width);
      assert.ok(open.column >= 360 && open.column <= 620);
    }
  }
});

function find(node, match) {
  if (Array.isArray(node)) return node.map((item) => find(item, match)).find(Boolean);
  if (!node?.props) return;
  return match(node.props) ? node.props : find(node.props.children, match);
}

test("post body and replies use the pane when available, with separate media and phone navigation", () => {
  const routes = [], opened = [];
  const { PostCard } = loadModule("src/components/post-card.tsx", {
    react: reactMock, "react/jsx-runtime": jsxRuntime,
    "react-native": { ...reactNativeMock, StyleSheet: { hairlineWidth: 1 } },
    "expo-router": { router: { push: ({ pathname }) => routes.push(pathname) } },
    "../data/languages": { useStrings: () => (s) => s },
    "../data/anilist/activity": { postSummary: () => "Summary", listAction: () => "Read" },
    "../data/feed-preview": { rememberPost() {} },
    "../data/time-ago": { timeAgo: () => "now" },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }), raised: () => ({}) },
  });
  const post = { id: "7", kind: "text", user: { name: "A" }, replyCount: 2 };
  const onOpen = (item) => opened.push(item.id);
  const body = (tree) => find(tree, (p) => p.accessibilityLabel?.endsWith("Open post"));
  const card = PostCard({ post, onOpen });
  body(card).onPress();
  find(card, (p) => p.accessibilityLabel === "2 replies").onPress();
  const list = PostCard({ post: { ...post, kind: "list", media: { id: 42, title: "Kingdom" } }, onOpen });
  find(list, (p) => p.accessibilityLabel === "Read Kingdom").onPress();
  assert.deepEqual(opened, ["7", "7", "7"]);
  assert.deepEqual(routes, []);
  find(list, (p) => p.children === "Kingdom").onPress();
  body(PostCard({ post })).onPress();
  assert.deepEqual(routes, ["/anime/[id]", "/post/[key]"]);
  assert.equal(body(PostCard({ post, detail: true })), undefined);
});
