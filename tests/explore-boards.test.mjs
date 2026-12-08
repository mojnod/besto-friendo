import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadCovers, loadRelease } from "./helpers/release.mjs";

// Same rule as src/data/profile-tier-shape.ts; columns pass through as an older backend would get them.
const PROFILE_TIER = { profileColumns: async (columns) => columns, profileTier: (row) => (row?.membership_tier === "plus" || row?.membership_tier === "founding") ? row.membership_tier : row?.is_premium ? "founding" : "free" };

function boards(db = null) {
  const source = ts.transpileModule(fs.readFileSync("src/data/explore-boards.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: (name) => name === "./profile-tier" ? PROFILE_TIER : name === "./release" ? loadRelease() : name === "./covers" ? loadCovers() : name === "./auth" ? { db } : name === "./home-feed" ? {
      currentAnimeSeason: (date = new Date()) => ({ season: ["Winter", "Spring", "Summer", "Fall"][Math.floor(date.getMonth() / 3)], year: date.getFullYear() }),
    } : name === "./catalog-api" ? {} : {},
  });
  return exports;
}

test("season picker includes upcoming quarters across the year boundary", () => {
  const { currentUpcomingSeasons } = boards();
  const options = currentUpcomingSeasons(new Date("2026-09-27T12:00:00Z"), 3);

  assert.deepEqual(Array.from(options, (item) => `${item.season} ${item.year}`), [
    "Summer 2026", "Fall 2026", "Winter 2027", "Spring 2027",
  ]);
});

test("season dropdown options sort newest to oldest across years", () => {
  const { sortSeasonsNewestFirst } = boards();
  const seasons = [
    { season: "Summer", year: 2026 }, { season: "Spring", year: 2026 },
    { season: "Winter", year: 2027 }, { season: "Fall", year: 2025 },
    { season: "Fall", year: 2026 }, { season: "Winter", year: 2026 },
  ];

  assert.deepEqual(Array.from(sortSeasonsNewestFirst(seasons), (item) => `${item.season} ${item.year}`), [
    "Winter 2027", "Fall 2026", "Summer 2026", "Spring 2026", "Winter 2026", "Fall 2025",
  ]);
});

function season(id, order, community, ratingCount, franchiseId = 10) {
  return { id, title: `Season ${order}`, community, ratingCount, franchiseId, isSeries: true, seasonOrder: order };
}

function fakeClient(tables) {
  const calls = [];
  return { calls, from(name) {
    const call = { name, order: [] };
    calls.push(call);
    const filters = [];
    let start = 0, end = Infinity;
    const q = {
      select: () => q, or: () => q, limit: () => q,
      eq: (column, value) => { filters.push(row => row[column] === undefined || row[column] === value); return q; },
      in: (column, values) => { filters.push(row => values.includes(row[column])); return q; },
      gte: (column, value) => { filters.push(row => row[column] >= value); return q; },
      order: (column, opts) => { call.order.push([column, opts?.ascending !== false]); return q; },
      range: (from, to) => { start = from; end = to; return q; },
      then(resolve) {
        const rows = (tables[name] ?? []).filter(row => filters.every(filter => filter(row))).sort((a, b) => {
          for (const [column, ascending] of call.order) {
            const order = String(a[column] ?? "").localeCompare(String(b[column] ?? ""));
            if (order) return ascending ? order : -order;
          }
          return 0;
        });
        return resolve({ data: rows.slice(start, end + 1), error: null });
      },
    };
    return q;
  } };
}

function trendingHarness(tables) {
  const calls = [];
  const from = (name) => {
    const call = { table: name };
    calls.push(call);
    const q = {
      select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q,
      like: (column, pattern) => { call.like = [column, pattern]; return q; },
      gte: (column, value) => { call.gte = [column, value]; return q; },
      then: (resolve) => resolve({ data: tables[name] ?? [], error: null }),
    };
    return q;
  };
  const source = ts.transpileModule(fs.readFileSync("src/data/explore-boards.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, Date, require: (name) => name === "./profile-tier" ? PROFILE_TIER : name === "./release" ? loadRelease() : name === "./covers" ? loadCovers() : name === "./auth" ? { db: { from } } : {} });
  return { ...exports, calls };
}
