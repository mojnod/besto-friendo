// How well does a Besto Type match what members actually like? Runs the app's own engine (src/data/besto-type) on the
// real AniList lists fetched by fetch.mjs. Usage: node eval.mjs <repo>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const repo = path.resolve(process.argv[2] ?? ".");
const require = createRequire(path.join(repo, "package.json"));
const ts = require("typescript");
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
for (const name of ["taxonomy", "engine"]) {
  const source = fs.readFileSync(path.join(repo, "src/data/besto-type", `${name}.ts`), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText.replace('require("./taxonomy")', 'require("./taxonomy.cjs")');
  fs.writeFileSync(path.join(here, `${name}.cjs`), js);
}
const localRequire = createRequire(path.join(here, "x.cjs"));
const engine = localRequire("./engine.cjs");
const { AXES } = localRequire("./taxonomy.cjs");

// --- data ---------------------------------------------------------------------------------------------------------
const STATUS = { CURRENT: "watching", REPEATING: "watching", COMPLETED: "completed", PAUSED: "on_hold", DROPPED: "dropped", PLANNING: "planned" };
const FORMAT = { MOVIE: "Movie", TV: "TV", ONA: "ONA", OVA: "OVA", SPECIAL: "Special", MANGA: "Manga", NOVEL: "Light Novel", ONE_SHOT: "One Shot" };
function toTaste(entry, kind) {
  const m = entry.media;
  return {
    id: m.id, kind, score: entry.score > 0 ? entry.score : null, status: STATUS[entry.status] ?? null,
    watched: entry.progress ?? 0, episodes: (kind === "anime" ? m.episodes : m.chapters) ?? 0, rewatches: entry.repeat ?? 0,
    favorite: Boolean(entry.favourite), genres: m.genres ?? [], tags: (m.tags ?? []).map((t) => ({ name: t.name, rank: t.rank, spoiler: t.isMediaSpoiler })),
    community: m.averageScore ? m.averageScore / 10 : 0, popularity: m.popularity ?? 0, year: m.seasonYear ?? undefined, type: FORMAT[m.format] ?? m.format,
  };
}
const data = JSON.parse(fs.readFileSync(path.join(here, "lists.json"), "utf8"));

// --- helpers --------------------------------------------------------------------------------------------------------
let seed = 7;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = (items) => { const a = [...items]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function ranks(values) {
  const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(values.length);
  for (let i = 0; i < order.length;) { let j = i; while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++; for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2; i = j + 1; }
  return r;
}
function pearson(x, y) {
  const n = x.length; if (n < 3) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
const spearman = (x, y) => pearson(ranks(x), ranks(y));
const mean = (values) => { const v = values.filter((x) => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const median = (values) => { const v = values.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
function auc(positives, negatives) {
  if (!positives.length || !negatives.length) return null;
  let wins = 0; for (const p of positives) for (const n of negatives) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (positives.length * negatives.length);
}
/** How well a title fits a Besto Type: the type's axis scores (centred on a typical fan) weighed by what the title is about. */
/** The same, with what the member rates up (likes) instead of what they watch most (axes). */
function leanAffinity(type, title) {
  const vector = engine.titleVector(title);
  const mass = AXES.reduce((total, axis) => total + vector[axis], 0);
  if (!mass) return null;
  return AXES.reduce((total, axis) => total + (type.likes[axis] - 50) * vector[axis], 0) / mass;
}
function affinity(type, title) {
  const vector = engine.titleVector(title);
  const mass = AXES.reduce((total, axis) => total + vector[axis], 0);
  if (!mass) return null;
  return AXES.reduce((total, axis) => total + (type.axes[axis] - 50) * vector[axis], 0) / mass;
}

// --- evaluation ---------------------------------------------------------------------------------------------------
const FOLDS = 5;
const results = { anime: [], manga: [] };
const members = Object.entries(data.users);
for (const kind of ["anime", "manga"]) {
  const baseline = engine.TASTE_NORMS[kind];
  const libraries = members.map(([id, record]) => ({ id, name: record.name, titles: (record[kind] ?? []).map((entry) => toTaste(entry, kind)) }))
    .filter((member) => member.titles.filter((t) => t.score != null && engine.engagement(t) > 0).length >= 30);
  const fullTypes = new Map(libraries.map((member) => [member.id, engine.computeBestoType(member.titles, baseline)]));
  for (const [index, member] of libraries.entries()) {
    const usable = member.titles.filter((t) => engine.engagement(t) > 0);
    const scored = shuffle(usable.filter((t) => t.score != null));
    const unscored = usable.filter((t) => t.score == null);
    const other = fullTypes.get(libraries[(index + 1 + Math.floor(random() * (libraries.length - 1))) % libraries.length].id);
    const fold = { own: [], other: [], community: [], combined: [], communityOnly: [], lean: [] };
    const heldAff = [], heldScore = [], heldCommunity = [];
    let predErr = [], meanErr = [], lineErr = [], predCount = 0, predTried = 0;
    for (let f = 0; f < FOLDS; f++) {
      const test = scored.filter((_, i) => i % FOLDS === f);
      const train = [...scored.filter((_, i) => i % FOLDS !== f), ...unscored];
      const type = engine.computeBestoType(train, baseline);
      const rows = test.map((t) => ({ t, own: affinity(type, t), other: affinity(other, t) })).filter((r) => r.own != null);
      if (rows.length < 5) continue;
      const scores = rows.map((r) => r.t.score);
      fold.own.push(spearman(rows.map((r) => r.own), scores));
      fold.other.push(spearman(rows.map((r) => r.other), scores));
      const leanRows = test.map((t) => ({ t, v: leanAffinity(type, t) })).filter((r) => r.v != null);
      fold.lean.push(spearman(leanRows.map((r) => r.v), leanRows.map((r) => r.t.score)));
      const withCommunity = rows.filter((r) => r.t.community > 0);
      if (withCommunity.length >= 5) fold.community.push(spearman(withCommunity.map((r) => r.t.community), withCommunity.map((r) => r.t.score)));
      for (const r of rows) { heldAff.push(r.own); heldScore.push(r.t.score); heldCommunity.push(r.t.community); }
      // The app's predicted score versus guessing the member's own average, and versus the community line alone.
      const trainScored = train.filter((t) => t.score != null);
      const avg = trainScored.reduce((a, t) => a + t.score, 0) / trainScored.length;
      for (const t of test) {
        if (!(t.community > 0)) continue;
        predTried++;
        const prediction = engine.predictScore(t, train);
        if (!prediction) continue;
        predCount++;
        predErr.push(Math.abs(prediction.score - t.score));
        meanErr.push(Math.abs(avg - t.score));
        const shifted = avg + (t.community - mean(trainScored.filter((x) => x.community > 0).map((x) => x.community)));
        lineErr.push(Math.abs(Math.min(10, Math.max(1, shifted)) - t.score));
      }
    }
    // Does the type add anything once AniList's score is known? Rank correlation of the score with community vs community + affinity (z-scored).
    const z = (values) => { const m = mean(values), s = Math.sqrt(mean(values.map((v) => (v - m) ** 2))) || 1; return values.map((v) => (v - m) / s); };
    const valid = heldCommunity.map((c, i) => c > 0 ? i : -1).filter((i) => i >= 0);
    const zc = z(valid.map((i) => heldCommunity[i])), za = z(valid.map((i) => heldAff[i])), ys = valid.map((i) => heldScore[i]);
    const communityRho = spearman(zc, ys), combinedRho = spearman(zc.map((v, i) => v + 0.5 * za[i]), ys);
    // Finished versus dropped: does the type fit what they finished better than what they dropped?
    const fullType = fullTypes.get(member.id);
    const half = shuffle(usable);
    const typeA = engine.computeBestoType(half.slice(0, half.length / 2), baseline), typeB = engine.computeBestoType(half.slice(half.length / 2), baseline);
    const dropAuc = (() => {
      const dropped = usable.filter((t) => t.status === "dropped"), completed = usable.filter((t) => t.status === "completed");
      if (dropped.length < 5) return null;
      // Leave-out: the type comes from everything except the titles being compared would be ideal; with folds the
      // effect of one title is small, so use the type without dropped titles and a matching number of completed ones.
      const sample = shuffle(completed).slice(0, Math.max(dropped.length, 10));
      const typeWithout = engine.computeBestoType(usable.filter((t) => !dropped.includes(t) && !sample.includes(t)), baseline);
      return auc(sample.map((t) => affinity(typeWithout, t)).filter((v) => v != null), dropped.map((t) => affinity(typeWithout, t)).filter((v) => v != null));
    })();
    results[kind].push({
      name: member.name, titles: usable.length, scored: scored.length,
      own: mean(fold.own), other: mean(fold.other), lean: mean(fold.lean), axes: fullType.axes, community: mean(fold.community), communityPooled: communityRho, combinedPooled: combinedRho,
      dropAuc, primary: fullType.primary.name, secondary: fullType.secondary.name,
      stablePrimary: typeA.primary.id === typeB.primary.id, stableTop3: typeA.ranked.slice(0, 3).some((r) => r.archetype.id === typeB.primary.id),
      predCoverage: predTried ? predCount / predTried : null, predMae: mean(predErr), meanMae: mean(meanErr), lineMae: mean(lineErr),
    });
  }
}

// --- report ---------------------------------------------------------------------------------------------------------
const pct = (v) => v == null ? "—" : `${Math.round(v * 100)}%`;
const f2 = (v) => v == null ? "—" : v.toFixed(2);
const lines = [];
for (const kind of ["anime", "manga"]) {
  const rows = results[kind];
  if (!rows.length) continue;
  const share = (fn) => rows.filter(fn).length / rows.length;
  const counts = {};
  for (const r of rows) counts[r.primary] = (counts[r.primary] ?? 0) + 1;
  lines.push(`## ${kind}: ${rows.length} members (median ${median(rows.map((r) => r.scored))} scored titles each)`);
  lines.push(`held-out rank correlation, own type:       mean ${f2(mean(rows.map((r) => r.own)))}  median ${f2(median(rows.map((r) => r.own)))}  positive for ${pct(share((r) => r.own > 0))}`);
  lines.push(`held-out rank correlation, someone else's: mean ${f2(mean(rows.map((r) => r.other)))}  positive for ${pct(share((r) => r.other > 0))}`);
  lines.push(`held-out, likes (what they rate up):         mean ${f2(mean(rows.map((r) => r.lean)))}  positive for ${pct(share((r) => r.lean > 0))}`);
  lines.push(`average axis score across members: ${AXES.map((axis) => `${axis} ${Math.round(mean(rows.map((r) => r.axes[axis])))}`).join(", ")}`);
  lines.push(`own beats someone else's for:               ${pct(share((r) => r.own > r.other))}`);
  lines.push(`AniList average score alone:                mean ${f2(mean(rows.map((r) => r.community)))}`);
  lines.push(`AniList score + type (pooled held-out):     ${f2(mean(rows.map((r) => r.combinedPooled)))} vs ${f2(mean(rows.map((r) => r.communityPooled)))} without; type helps for ${pct(share((r) => r.combinedPooled > r.communityPooled))}`);
  const drops = rows.filter((r) => r.dropAuc != null);
  lines.push(`finished vs dropped (AUC, 0.5 = chance):    mean ${f2(mean(drops.map((r) => r.dropAuc)))} over ${drops.length} members with 5+ drops`);
  lines.push(`same primary type from two random halves:   ${pct(share((r) => r.stablePrimary))}; in the other half's top 3: ${pct(share((r) => r.stableTop3))}`);
  lines.push(`predicted score: covers ${pct(mean(rows.map((r) => r.predCoverage)))} of titles; mean error ${f2(mean(rows.map((r) => r.predMae)))} vs ${f2(mean(rows.map((r) => r.meanMae)))} guessing their average, ${f2(mean(rows.map((r) => r.lineMae)))} AniList score shifted by their average`);
  lines.push(`primary types: ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(", ")}`);
  lines.push("");
}
fs.writeFileSync(path.join(here, "results.json"), JSON.stringify(results, null, 1));
console.log(lines.join("\n"));
