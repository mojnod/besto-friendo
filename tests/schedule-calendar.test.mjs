import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (path) => ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const schedule = {}, calendar = {};
vm.runInNewContext(compile("src/data/airing-schedule.ts"), { exports: schedule, Date, require: (name) => name === "./covers" ? { pickCover: () => null } : { createKeyedCache: () => ({}) } });
vm.runInNewContext(compile("src/data/schedule-calendar.ts"), { exports: calendar, Date, require: () => schedule });
const { scheduleCalendarDays, scheduleCalendarRows, scheduleCalendarMetrics } = calendar;
const plain = (value) => JSON.parse(JSON.stringify(value));
const entry = (id, at) => ({ id, title: `Show ${id}`, at, episode: 3, total: 12, members: 100, projected: false });
function inZone(zone, run) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try { return run(); }
  finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
}

test("the calendar includes seven local dates, empty days and the correct Today across a year boundary", () => inZone("Etc/UTC", () => {
  const now = Date.parse("2026-12-31T12:00:00Z"), days = scheduleCalendarDays([entry(1, "2027-01-02T18:00:00Z")], now);
  assert.deepEqual(plain(days.map((day) => day.key)), ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06"]);
  assert.equal(days[0].today, true); assert.equal(days[1].today, false);
  assert.equal(days[1].items.length, 0); assert.equal(days[2].items[0].id, 1);
}));

test("airings group by the phone's date rather than the UTC date", () => inZone("Asia/Shanghai", () => {
  const days = scheduleCalendarDays([entry(1, "2026-10-15T16:30:00Z")], Date.parse("2026-10-15T15:00:00Z"));
  assert.equal(days[0].key, "2026-10-15"); assert.equal(days[0].items.length, 0);
  assert.equal(days[1].key, "2026-10-16"); assert.equal(days[1].items[0].id, 1);
}));

test("the end of the rolling seven-day window is preserved even on an eighth local date", () => inZone("Etc/UTC", () => {
  const days = scheduleCalendarDays([entry(1, "2026-10-22T10:00:00Z")], Date.parse("2026-10-15T12:00:00Z"));
  assert.equal(days.length, 8); assert.equal(days[7].key, "2026-10-22"); assert.equal(days[7].items[0].id, 1);
}));

test("daylight-saving changes cannot duplicate or skip calendar dates", () => inZone("America/New_York", () => {
  for (const start of ["2026-03-07T12:00:00-05:00", "2026-10-31T12:00:00-04:00"]) {
    const now = new Date(start), days = scheduleCalendarDays([], now.getTime());
    assert.equal(days.length, 7); assert.equal(new Set(days.map((day) => day.key)).size, 7);
    for (let index = 0; index < 7; index++) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + index);
      assert.equal(days[index].key, schedule.dayKey(date));
    }
  }
}));

test("virtualized calendar rows retain every airing, chronological columns and empty slots", () => {
  const now = new Date(2026, 9, 15, 0).getTime();
  const entries = Array.from({ length: 500 }, (_, id) => {
    const date = new Date(now); date.setDate(date.getDate() + id % 7); date.setHours(1 + id % 22, id % 60);
    return entry(id + 1, date.toISOString());
  }).reverse();
  const days = scheduleCalendarDays(entries, now), rows = scheduleCalendarRows(days);
  const ids = rows.flatMap((row) => row.entries.filter(Boolean).map((item) => item.id));
  assert.equal(ids.length, 500); assert.equal(new Set(ids).size, 500);
  assert.equal(rows.length, Math.ceil(500 / 7));
  assert.ok(rows.every((row) => row.entries.length === 7));
  assert.ok(days.every((day) => day.items.every((item, index) => !index || day.items[index - 1].at <= item.at)));
  assert.equal(entries[0].id, 500, "the shared schedule is not reordered in place");
  assert.equal(scheduleCalendarRows(scheduleCalendarDays([], now)).length, 1, "empty days still have a visible empty state");
});

test("calendar uses larger poster columns with page gutters and reserves space for larger date labels", () => {
  for (const width of [320, 375, 844, 1200]) {
    const normal = scheduleCalendarMetrics(width, 7), large = scheduleCalendarMetrics(width, 7, 2);
    assert.ok(normal.columnWidth >= 108 && normal.columnWidth <= 140);
    assert.equal(normal.edgePadding, 20);
    assert.equal(normal.calendarWidth, width - 40);
    assert.equal(normal.boardWidth, normal.columnWidth * 7 + normal.gap * 6);
    assert.equal(large.posterHeight, normal.posterHeight);
    assert.equal(large.rowHeight, normal.rowHeight); assert.ok(large.headerHeight > normal.headerHeight);
  }
});

test("the list remains the default and the chosen week view persists safely", async () => {
  let stored = null;
  const api = {};
  vm.runInNewContext(compile("src/data/schedule-preferences.ts"), { exports: api, require: () => ({ getItem: async () => stored, setItem: async (_key, value) => { stored = value; } }) });
  assert.equal(await api.loadScheduleView(), "List");
  await api.saveScheduleView("Week"); assert.equal(await api.loadScheduleView(), "Week");
  await api.saveScheduleView("List"); assert.equal(await api.loadScheduleView(), "List");
  stored = "garbage"; assert.equal(await api.loadScheduleView(), "List");
  const broken = {};
  vm.runInNewContext(compile("src/data/schedule-preferences.ts"), { exports: broken, require: () => ({ getItem: async () => { throw new Error("storage"); }, setItem: async () => { throw new Error("storage"); } }) });
  assert.equal(await broken.loadScheduleView(), "List"); await broken.saveScheduleView("Week");
});
