import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const taxonomy = {};
vm.runInNewContext(compile("src/data/besto-type/taxonomy.ts"), { exports: taxonomy });
const engine = {};
vm.runInNewContext(compile("src/data/besto-type/engine.ts"), { exports: engine, require: () => taxonomy, Math, Map, Set, Date, Number, Object, Array, JSON });

let id = 0;
const title = (genres, score, extra = {}) => ({ id: ++id, kind: "anime", score, status: "completed", genres, tags: [], community: 7.5, ...extra });
const library = (spec) => spec.flatMap(([genres, count, score]) => Array.from({ length: count }, () => title(genres, score)));

test("the norms are calibrated: every axis has a typical share and a spread for anime and manga", () => {
  for (const kind of ["anime", "manga"]) {
    for (const axis of taxonomy.AXES) {
      assert.ok(engine.TASTE_NORMS[kind].mean[axis] > 0 && engine.TASTE_NORMS[kind].mean[axis] < 0.3, `${kind} ${axis} mean`);
      assert.ok(engine.TASTE_NORMS[kind].spread[axis] > 0, `${kind} ${axis} spread`);
    }
  }
});

test("a library that watches far more romance than a typical member is a Romantic", () => {
  const type = engine.computeBestoType(library([[["Romance"], 30, 8], [["Action"], 8, 7], [["Comedy"], 6, 7]]));
  assert.equal(type.primary.axis, "romance");
  assert.ok(type.axes.romance > 70 && type.axes.romance < 100, `romance ${type.axes.romance}`);
  assert.equal(type.confidence, "confident");
});

test("likes follow scores, not counts: rating action low and romance high leans the likes that way", () => {
  const type = engine.computeBestoType(library([[["Action"], 25, 5], [["Romance"], 12, 9], [["Comedy"], 12, 7]]));
  assert.ok(type.likes.romance > 60, `romance likes ${type.likes.romance}`);
  assert.ok(type.likes.action < 45, `action likes ${type.likes.action}`);
  // Watching lots of action still shows in the axes: the label is what they watch, likes are what they rate up.
  assert.ok(type.axes.action > type.axes.romance - 40);
});

test("a handful of titles stays close to typical instead of over-reading them", () => {
  const type = engine.computeBestoType(library([[["Horror"], 3, 9]]));
  assert.equal(type.confidence, "none");
  for (const axis of taxonomy.AXES) assert.ok(Math.abs(type.axes[axis] - 50) < 30, `${axis} ${type.axes[axis]}`);
});

test("a rare axis needs a real lean: one art-heavy title among many ordinary ones does not make a Connoisseur", () => {
  const type = engine.computeBestoType([...library([[["Action", "Adventure"], 20, 7], [["Comedy", "Slice of Life"], 20, 7], [["Drama", "Romance"], 20, 7]]),
    title([], 10, { tags: [{ name: "Surreal Comedy", rank: 90 }] })]);
  assert.notEqual(type.primary.id, "connoisseur");
});

test("recommendations favour what the member rates up", () => {
  const titles = library([[["Action"], 25, 5], [["Romance"], 15, 9], [["Comedy"], 10, 7]]);
  const type = engine.computeBestoType(titles);
  const candidates = [
    { title: title(["Romance"], null, { status: null, community: 7.5 }), sources: [] },
    { title: title(["Action"], null, { status: null, community: 7.5 }), sources: [] },
  ];
  const ranked = engine.rankRecommendations(candidates, titles, type, 2);
  assert.equal(ranked[0].id, candidates[0].title.id);
});

test("the twentieth positive rating unlocks Besto Type even with missing tags or many unrated completions", () => {
  const titles = library([[["Action"], 100, null], [["Drama"], 19, 8]]);
  titles.push(title(["Comedy"], 0, { favorite: true }));
  assert.equal(engine.tasteCount(titles), 19);
  assert.equal(engine.computeBestoProfile(titles).overall.confidence, "none");
  const progress = {};
  vm.runInNewContext(compile("src/data/persona-progress.ts"), { exports: progress, require: () => ({
    ...engine, getCachedQuickLogLibrary: () => titles, forgetBestoProfiles() {},
  }) });
  let reveals = 0;
  progress.subscribePersonaUnlocked(() => { reveals++; });
  progress.notePersonaProgress("1", true);
  assert.equal(reveals, 0);
  titles.push(title([], 7, { kind: "manga" }));
  progress.notePersonaProgress("1", true);
  assert.equal(reveals, 1);
  assert.notEqual(engine.computeBestoProfile(titles).overall.confidence, "none");
  progress.notePersonaProgress("1", false);
  titles.push(title(["Drama"], 9));
  progress.notePersonaProgress("1", true);
  assert.equal(reveals, 1);
});

test("the card always names the overall top two, even with distinct anime and manga leaders", () => {
  const anime = library([[["Drama"], 26, 8]]);
  const manga = library([[["Romance"], 120, 8]]).map(row => ({ ...row, kind: "manga" }));
  const profile = engine.computeBestoProfile([...anime, ...manga]);
  const [first, second] = profile.overall.ranked;
  assert.notEqual(profile.anime.primary.id, profile.manga.primary.id);
  assert.notEqual(first.archetype.id, profile.anime.primary.id);
  assert.equal(profile.name, first.archetype.name + " × " + second.archetype.short);
});

test("a plan-to-read backlog cannot shift the overall anime baseline", () => {
  const anime = library([[["Action"], 26, 8], [["Romance"], 10, 6], [["Drama"], 10, 9]]);
  const plans = Array.from({ length: 200 }, () => title(["Comedy"], null, { kind: "manga", status: "planned" }));
  assert.deepEqual(engine.computeBestoProfile([...anime, ...plans]).overall, engine.computeBestoProfile(anime).overall);
});
