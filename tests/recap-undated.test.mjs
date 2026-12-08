import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

test("'That day' saves the day the title was marked finished, in the member's timezone, as both watch dates", async () => {
  const saves = [];
  const entry = { score: 8, status: "completed", favorite: false, episodes: 12, following: false };
  const watch = { startDate: "", endDate: "2026-10-07", sequence: 1, updatedAt: null, startedAt: null, completedAt: "2026-10-07T22:30:00Z" };
  const { dateWatchOnFinishDay } = loadModule("src/data/recap-undated.ts", { "./quick-log": {
    loadQuickLogEntry: async () => entry, loadQuickLogWatch: async () => watch,
    saveQuickLogWatchDates: async (...args) => { saves.push(args); },
  } });
  await dateWatchOnFinishDay("me", 5, "2026-10-07T22:30:00Z", "Europe/Paris");
  assert.equal(saves.length, 1);
  const [userId, malId, previous, start, end, saved, librarySaved] = saves[0];
  assert.deepEqual([userId, malId, start, end, librarySaved], ["me", 5, "2026-10-08", "2026-10-08", false]);
  assert.equal(previous, watch);
  assert.equal(saved, entry);
});
