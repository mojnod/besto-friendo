import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadModule } from "./helpers/chart-mocks.mjs";

const jsx = (type, props) => ({ type, props });
const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function nodes(node) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children)];
}
const styles = (node) => Array.isArray(node.props?.style) ? node.props.style : [node.props?.style];
function card(kind, format, props = {}) {
  const cells = [], effects = [], readiness = [];
  let index = 0;
  const slot = (create) => { const at = index++; return cells[at] ?? (cells[at] = create()); };
  const react = {
    useState: (initial) => { const cell = slot(() => ({ value: initial })); return [cell.value, (next) => { cell.value = typeof next === "function" ? next(cell.value) : next; }]; },
    useEffect: (effect, deps) => { const cell = slot(() => ({})); if (!cell.deps || deps.some((value, at) => value !== cell.deps[at])) { cell.deps = deps; effects.push(effect); } },
  };
  const extras = {}, story = {}, colors = {}, buckets = {};
  vm.runInNewContext(compile("src/data/recap-extras.ts"), { exports: extras, Date, Intl });
  vm.runInNewContext(compile("src/data/recap-story.ts"), { exports: story, Date, require: () => extras });
  vm.runInNewContext(compile("src/data/chart-colors.ts"), { exports: colors });
  vm.runInNewContext(compile("src/data/rating-buckets.ts"), { exports: buckets });
  const c = { hero: "#25272F", heroText: "#F4F2EE", heroMuted: "#C3C4CB", heroAccent: "#FFCA4B" };
  const modules = {
    "../design/besto-wash": { StaticWash: "StaticWash", lift: (color) => color },
    react, "react/jsx-runtime": { jsx, jsxs: jsx }, "react-native": { View: "View", Text: "Text" },
    "expo-image": { Image: "Image" }, "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "../design/ui": { useUI: () => ({ c, s: {} }) }, "../design/grain": { Grain: "Grain" }, "../design/aurora": { Aurora: "Aurora" }, "../data/recap-story": story, "../data/chart-colors": colors, "../data/rating-buckets": buckets, "../data/score-format": loadModule("src/data/score-format.ts"),
    "./wordmark": { Wordmark: "Wordmark" }, "../design/fonts": { DISPLAY_FONT: "BricolageGrotesque_800ExtraBold" }, "../data/anime-persona": { personaFamily: () => null }, "../design/persona-colors": { personaTagColors: () => ({ text: "#87B8FF", background: "#182B46" }) },
  };
  const exports = {};
  vm.runInNewContext(compile("src/components/recap-story-card.tsx"), { exports, require: (name) => modules[name] });
  const recap = {
    year: 2026, season: null, period_start: "2026-01-01", period_end: "2027-01-01",
    started: 3, completed: 2, dropped: 0, ratings_logged: 5,
    genres: [{ name: "Drama", count: 3 }, { name: "Adventure", count: 1 }], studios: [{ name: "Studio", count: 2 }],
    top_rated: Array.from({ length: 5 }, (_, index) => ({ mal_id: index + 1, title: `Anime ${index + 1}`, cover_image: `cover-${index}.jpg`, score: 10 - index / 2 })),
    extras: { episodes: 24, minutes: 576, longestStreak: 4, titlesWatched: 2 },
  };
  const render = () => { index = 0; const tree = exports.RecapStoryCard({ recap, username: "kai", kind, format, onReady: (value) => readiness.push(value), ...props }); effects.splice(0).forEach((effect) => effect()); return tree; };
  return { render, readiness };
}

test("all recap layouts wait for their visible artwork and can share when a cover fails", () => {
  for (const format of ["square", "story"]) for (const kind of ["summary", "favorites", "taste"]) {
    const s = card(kind, format); let tree = s.render();
    assert.equal(s.readiness.at(-1), false);
    assert.equal(nodes(tree).find(node => node.type === "StaticWash").props.shape, format === "story" ? "tall" : "square");
    tree.props.onLayout({ nativeEvent: { layout: { width: 335 } } });
    const images = nodes(tree).filter((node) => node.type === "Image");
    assert.ok(!images.some((node) => String(node.props.source).includes("shooting-star")), "share card has no star image");
    assert.ok(!nodes(tree).some((node) => node.type === "Text" && node.props.children === "✦"), "share card has no star glyph");
    assert.equal(images.filter((node) => node.props.source?.uri).length, kind === "taste" ? format === "square" ? 0 : 5 : 5); // the fixture has five rated titles
    images.forEach((node) => node.props.source?.uri ? node.props.onError() : node.props.onLoad());
    tree = s.render();
    assert.equal(s.readiness.at(-1), true);
    assert.equal(nodes(tree).filter((node) => node.type === "Image" && node.props.source?.uri).length, 0);
    assert.ok(nodes(tree).some((node) => node.type === "Text" && node.props.children === "@kai"));
  }
});

test("favorites keep the first title and score while taste cards use ranked genre counts", () => {
  const favorites = nodes(card("favorites", "square").render()).filter((node) => node.type === "Text");
  assert.ok(favorites.some((node) => node.props.children === "Anime 1"));
  assert.ok(favorites.some((node) => Array.isArray(node.props.children) && node.props.children[0] === "10.0"));
  const taste = nodes(card("taste", "story").render()).filter((node) => node.type === "Text");
  assert.ok(taste.some((node) => node.props.children === "Drama"));
  assert.ok(taste.some((node) => node.props.children === "Studio"));
});

test("square recap metrics finish above the identity footer", () => {
  const s = card("summary", "square");
  let tree = s.render();
  tree.props.onLayout({ nativeEvent: { layout: { width: 335 } } });
  tree = s.render();
  const all = nodes(tree);
  const metrics = all.find((node) => node.type === "View" && styles(node).some((style) => style?.top === 226));
  const footer = all.find((node) => node.type === "View" && styles(node).some((style) => style?.top === 283));
  assert.ok(metrics, "square metrics row is laid out at the compact position");
  assert.ok(footer, "square identity footer is present");
  assert.ok(226 + 40 < 283, "metric labels have a clear gap before the footer");
});

test("every card shows the list it is given, the favorites card under its label; an empty list falls back to watched", () => {
  const titles = [{ mal_id: 9, title: "Fall show", cover_image: "fall.jpg", score: 8.75 }];
  for (const kind of ["summary", "taste"]) {
    const images = nodes(card(kind, "story", { titles }).render()).filter((node) => node.type === "Image" && node.props.source?.uri);
    assert.deepEqual(images.map((node) => node.props.source.uri), ["fall.jpg"], kind);
  }
  assert.equal(nodes(card("summary", "story", { titles: [] }).render()).filter((node) => node.type === "Image" && node.props.source?.uri).length, 5);
  const texts = nodes(card("favorites", "story", { titles, favoritesLabel: "HIGHEST RATED · AIRED" }).render()).filter((node) => node.type === "Text");
  assert.ok(texts.some((node) => node.props.children === "Fall show"));
  assert.ok(!texts.some((node) => node.props.children === "Anime 1"));
  assert.ok(texts.some((node) => node.props.children === "HIGHEST RATED · AIRED"));
});

test("hot takes, scorecard and milestones cards show their insights and wait for their covers", () => {
  const take = (mal_id, score, community) => ({ mal_id, title: `Take ${mal_id}`, cover_image: `take-${mal_id}.jpg`, score, community, difference: score - community });
  const insights = {
    gems: [take(11, 9.75, 7.4), take(12, 8.75, 4.4), take(13, 9, 7)], takes: [take(21, 2, 7.3)],
    scorecard: { top: Array.from({ length: 10 }, (_, index) => ({ mal_id: 30 + index, title: `Top ${index + 1}`, cover_image: `top-${index}.jpg`, rank: index + 1, community: 9 - index / 10, watched: index % 3 === 0 })),
      watched: 4, favorite: { title: "Top 1", score: 9.5, rank: 1 } },
    closest: null, sharedFavorites: [],
  };
  const milestones = [{ key: "fastest", mal_id: 5, title: "Quick show", value: "4 days", detail: "25 episodes" }];
  const flatText = (tree) => nodes(tree).filter((node) => node.type === "Text").map((node) => [].concat(node.props.children).join("")).join(" | ");
  for (const format of ["square", "story"]) {
    const takes = card("takes", format, { insights }); let tree = takes.render();
    tree.props.onLayout({ nativeEvent: { layout: { width: 335 } } });
    const covers = nodes(tree).filter((node) => node.type === "Image" && node.props.source?.uri);
    assert.equal(covers.length, format === "square" ? 2 : 3, "two gems and the one hot take on a story, one of each on a post");
    assert.equal(takes.readiness.at(-1), false);
    nodes(tree).filter((node) => node.type === "Image").forEach((node) => node.props.onLoad()); tree = takes.render();
    assert.equal(takes.readiness.at(-1), true);
    assert.match(flatText(tree), /HOT TAKES/);
    assert.match(flatText(tree), /MY HIDDEN GEMS/);
    assert.match(flatText(tree), /\+2\.3/);
    assert.match(flatText(tree), /−5\.3/);

    const scorecard = card("scorecard", format, { insights }).render();
    assert.equal(nodes(scorecard).filter((node) => node.type === "Image" && node.props.source?.uri).length, 10);
    assert.match(flatText(scorecard), /of the 10 highest-rated shows this year watched/);
    assert.equal(/MY FAVOURITE/.test(flatText(scorecard)), format === "story");

    const tiles = flatText(card("milestones", format, { milestones }).render());
    assert.match(tiles, /FASTEST FINISH \| 4 days \| Quick show · 25 episodes/);
    assert.match(tiles, /EPISODES \| 24/);
    assert.match(tiles, /MILESTONES/);
  }
});
