import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/airing-options.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(source, { exports, Set, Math, Date });
const { sortAiringOptions } = exports;

test("dated shows come first, soonest first, then the rest by popularity", () => {
  const sorted = sortAiringOptions([
    { id: "a", nextAt: null, members: 500 },
    { id: "b", nextAt: "2026-10-05T00:00:00Z", members: 10 },
    { id: "c", nextAt: "2026-10-01T00:00:00Z", members: 20 },
    { id: "d", nextAt: null, members: 900 },
  ]).map((item) => item.id).join("");
  assert.equal(sorted, "cbda");
});

const { upcomingLabel } = exports;
const OCT_3_2026 = Date.UTC(2026, 9, 3);

test("an upcoming show within the next few weeks shows its day", () => {
  assert.equal(upcomingLabel("2026-10-12", "fall", 2026, OCT_3_2026), "Premieres Oct 12");
  assert.equal(upcomingLabel("2026-10-03", "fall", 2026, OCT_3_2026), "Premieres Oct 3");
});

test("further out, only the month, because a far date is often a placeholder first of the month", () => {
  assert.equal(upcomingLabel("2027-10-01", "fall", 2027, OCT_3_2026), "Oct 2027");
});

test("a show still listed as not yet aired after its start says it premiered", () => {
  assert.equal(upcomingLabel("2026-09-28", "fall", 2026, OCT_3_2026), "Premiered Sep 28");
});

test("without a date, the season; without either, TBA", () => {
  assert.equal(upcomingLabel(null, "winter", 2027, OCT_3_2026), "Winter 2027");
  assert.equal(upcomingLabel(null, null, null, OCT_3_2026), "Date TBA");
  assert.equal(upcomingLabel("not a date", null, null, OCT_3_2026), "Date TBA");
});
