import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { jsxRuntime, loadModule, transpile } from "./helpers/chart-mocks.mjs";

function setup(gql) {
  const exports = {};
  let state = null;
  const modules = {
    "./anilist/client": { gql },
    react: { useCallback: fn => fn, useState: () => [state, value => { state = value; }] },
    "expo-router": { useFocusEffect: fn => fn() },
  };
  vm.runInNewContext(transpile("src/data/reported-chapter.ts"), { exports, require: name => modules[name], setTimeout });
  return exports;
}

const page = (...values) => ({ activities: values.map((progress, index) => ({ progress, userId: index + 1 })) });

test("tracker takes the highest valid recent chapter, including the end of a range", () => {
  const { highestChapter } = setup();
  assert.equal(highestChapter(page("68", "710", "704 - 710", "702", null, "9.5", "800 - 1")), 710);
  assert.equal(highestChapter({ activities: [{ userId: 1, progress: "901" }, { userId: 1, progress: "901" }] }), null);
  assert.equal(highestChapter(page("0", "", null, "12.5")), null);
});

test("Home and Library share one batched read and reuse only the resulting numbers", async () => {
  const calls = [];
  const { reportedChapter } = setup(async (query, vars, options) => {
    calls.push(query);
    assert.equal(options.auth, false);
    assert.equal(options.priority, "background");
    return { m0: page("11", "11"), m1: page("82", "1 - 82"), m2: null };
  });
  const values = await Promise.all([42, 43, 42, 44].map(reportedChapter));
  assert.deepEqual(values, [11, 82, 11, null]);
  assert.equal(await reportedChapter(43), 82);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].match(/Page\(perPage: 50\)/g).length, 3);
});

test("only active ongoing manga request estimates, and lower reports never replace personal progress", async () => {
  // Sample of public progress returned for Kingdom, including readers catching up.
  const { useChapterNote, reportedChapter } = setup(async () => ({ m0: page("901", "367 - 368", "897", "695 - 700", "883 - 894", "855 - 897", "535") }));
  const manga = { id: 46765, kind: "manga", airing: true, watched: 704 };
  assert.equal(useChapterNote(manga, false), null);
  assert.equal(useChapterNote({ ...manga, airing: false }), null);
  assert.equal(useChapterNote({ ...manga, kind: "anime" }), null);
  assert.equal(useChapterNote(manga), null);
  await reportedChapter(manga.id);
  assert.equal(useChapterNote(manga), "Ch 897");
  assert.equal(useChapterNote({ ...manga, watched: 897 }), null);
  assert.equal(useChapterNote({ ...manga, watched: 898 }), null);
});

test("the Home hero and slim row keep the next log action independent of reader reports", () => {
  const cards = loadModule("src/components/continue-tracking-card.tsx", {
    "react/jsx-runtime": jsxRuntime, "react-native": { Pressable: "Pressable" },
    "../data/media-words": loadModule("src/data/media-words.ts"),
    "../data/reported-chapter": { useChapterNote: () => "Ch 897" },
    "../data/languages": { useStrings: () => key => key },
    "../design/ui": { useUI: () => ({ c: {}, s: {} }) }, "../design/fonts": { heavy: () => ({}) },
    "./hold-repeat": { useHoldRepeat: () => ({}) },
  });
  const anime = { title: "Kingdom", kind: "manga", watched: 704, episodes: 0 };
  const labels = node => Array.isArray(node) ? node.flatMap(labels) : node?.props ? [node.props.accessibilityLabel, ...labels(node.props.children)] : [];
  for (const Card of [cards.ContinueTrackingHero, cards.ContinueTrackingCard]) {
    const rendered = labels(Card({ anime, active: true }));
    assert.ok(rendered.some(label => label?.includes("704") && label.includes("Ch 897")));
    assert.ok(rendered.includes("Log chapter 705 of Kingdom"));
  }
});

test("the log buttons stop at the latest chapter readers have logged, and only for manga still running", async () => {
  const { reportedChapter, chapterNotOut, latestReportedChapter } = setup(async () => ({ m0: page("901", "897", "855 - 897") }));
  const manga = { id: 46765, kind: "manga", airing: true, watched: 0 };
  assert.equal(chapterNotOut(manga, 896), false, "nothing is known before the lookup");
  await reportedChapter(manga.id);
  assert.equal(latestReportedChapter(manga), 897);
  assert.equal(chapterNotOut(manga, 896), false);
  assert.equal(chapterNotOut(manga, 897), true);
  assert.equal(chapterNotOut({ ...manga, airing: false }, 897), false);
  assert.equal(chapterNotOut({ ...manga, kind: "anime" }, 897), false);
});
