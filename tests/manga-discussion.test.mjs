import assert from "node:assert/strict";
import test from "node:test";
import { jsxRuntime, loadModule, reactMock } from "./helpers/chart-mocks.mjs";

const { discussionRoute, discussionStart } = loadModule("src/data/discussion.ts");
const chat = loadModule("src/data/episode-chat.ts");

test("jumping ahead in ongoing manga keeps unread chapters behind a spoiler warning", () => {
  const state = [];
  let cursor = 0;
  const { default: Screen } = loadModule("src/app/episode-chat.tsx", {
    react: { ...reactMock, useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], value => { state[index] = value; }];
    } },
    "react/jsx-runtime": jsxRuntime,
    "react-native": { Platform: { OS: "android" }, StyleSheet: {}, FlatList: "List" },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "expo-router": { useLocalSearchParams: () => discussionRoute(42, 705, "manga").params },
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }) },
    "../data/auth": { currentUserId: () => "1" },
    "../data/app-data": { useNoticeActions: () => ({}) },
    "../data/anilist/media-cache": { cachedMedia: () => null },
    "../data/blocks": { useBlockedUsers() {} },
    "../data/quick-log": { getCachedQuickLogLibrary: () => [{ id: 42, watched: 704 }] },
    "../data/media-words": loadModule("src/data/media-words.ts"),
    "../components/use-discussion-composer": { useDiscussionComposer: () => ({ height: 0 }) },
    "../data/episode-chat": chat,
  });
  const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : node?.props
    ? [node.props, ...nodes(node.props.children), ...nodes(node.props.ListHeaderComponent), ...nodes(node.props.ListEmptyComponent)] : [];
  const render = () => { cursor = 0; return nodes(Screen()); };
  const control = label => render().find(props => props.accessibilityLabel === label || props.title === label);
  assert.ok(control("Go to Chapter 704"));
  control("Chapter 705, jump to chapter").onPress();
  control("Chapter number").onChangeText("900");
  control("Go").onPress();
  assert.ok(control("Chapter 900, jump to chapter"));
  assert.ok(control("Show Anyway"));
  control("Go to Chapter 704").onPress();
  assert.ok(control("Chapter 704, jump to chapter"));
  assert.equal(control("Show Anyway"), undefined);
});

test("discussion links respect reading progress, unknown lengths and anime airing limits", () => {
  const manga = { kind: "manga", episodes: 0 };
  assert.equal(discussionStart(manga, 0), 1);
  assert.equal(discussionStart(manga, 704), 704);
  assert.equal(discussionStart({ ...manga, episodes: 70 }, 72), 70);
  assert.equal(discussionStart({ ...manga, unreleased: true }, 0), 0);
  const link = discussionRoute(42, 704, "manga");
  assert.equal(link.pathname, "/episode-chat");
  assert.deepEqual({ ...link.params }, { animeId: "42", episode: "704", kind: "manga" });
  assert.equal(discussionStart({ episodes: 24, nextEpisode: { episode: 9 } }, 0), 8);
  assert.equal(discussionStart({ episodes: 24 }, 4), 4);
});

test("chapter lookup ignores other episodes, ranges and fractional chapters and prefers the busiest thread", async () => {
  const titles = ["Episode 12", "Chapter 12.5", "Chapters 12–14", "Chapter 120", "Ch. 12", "Chapter #12"];
  const threads = titles.map((title, id) => ({ id: id + 1, title: title + " Discussion", replyCount: 10 - id, createdAt: 10 }));
  const forum = loadModule("src/data/anilist/forum.ts", {
    "./client": { gql: async () => ({ Page: { threads } }) },
    "./activity": { mapUser: () => ({}) },
  });
  assert.equal((await forum.findEpisodeThread(42, 12, undefined, "manga")).id, "5");
  assert.equal((await forum.findEpisodeThread(42, 12)).id, "1");
  assert.equal(await forum.findEpisodeThread(42, 14, undefined, "manga"), null);
});

test("only explicit reader tags place a manga reply, even with a broadcast window", () => {
  const place = text => chat.replyEpisode({ text, createdAt: 20 }, { progress: "12" }, 12, { from: 10, to: 30 }, "manga");
  for (const text of ["Ch 12: Good", "Chapter 12 was fun", "**Ch. #12**", "Read chapter 12"]) assert.equal(place(text), 12);
  for (const text of ["Ep 12", "Great!", "Chapter 12.5", "Chapters 12-14"]) assert.equal(place(text), null);
  assert.equal(place("Ch 13: Next"), 13);
});

test("reader messages round trip through AniList replies with one chapter tag", async () => {
  const sent = [];
  const api = loadModule("src/data/episode-chat.ts", {
    "./anilist/activity": { saveReply: async (id, text) => sent.push({ id, text }), mapReply: row => row, mapUser: () => ({}) },
    "./anilist/client": { gql: async () => ({ Page: { pageInfo: { hasNextPage: false },
      activities: [{ id: 21, replies: [...sent, { text: "Ep 12: unrelated" }, { text: "Ch 13: spoiler" }] }] } }) },
  });
  await api.sendEpisodeMessage("21", 12, "Great!", "manga");
  assert.deepEqual(sent, [{ id: "21", text: "Ch 12: Great!" }]);
  const result = await api.loadEpisodeChatPage(42, 12, { page: 1, kind: "manga", window: null, following: false });
  assert.equal(result.messages.length, 1);
  assert.equal(api.withoutEpisodeTag(result.messages[0].text, 12, "manga"), "Great!");
  assert.equal(api.withEpisodeTag("Chapter 12: Good", 12, "manga"), "Chapter 12: Good");
  assert.equal(api.withEpisodeTag("Great!", 12), "Ep 12: Great!");
});
