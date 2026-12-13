import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const data = loadModule("src/widget/up-next-data.ts", { "@react-native-async-storage/async-storage": { default: {} } });
const plain = (value) => JSON.parse(JSON.stringify(value));
const now = Date.parse("2026-12-07T12:00:00Z");
const entry = (id, hours, episode = 3) => ({ id, title: `Show ${id}`, cover: `https://x/${id}.jpg`, episode, total: 12, at: new Date(now + hours * 3_600_000).toISOString(), members: 1, projected: false });

test("only shows on your list, watching first, each once, already aired left out", () => {
  const followed = new Map([[1, "plan"], [2, "watching"], [3, "watching"]]);
  const items = plain(data.upNextItems([entry(1, 1), entry(2, 5), entry(2, 30, 4), entry(3, -1), entry(4, 2)], followed, now));
  assert.deepEqual(items.map((item) => [item.id, item.episode, item.watching]), [[2, 3, true], [1, 3, false]]);
});

test("the widget drops episodes that have aired since the app saved them", () => {
  const snapshot = { savedAt: now, signedIn: true, items: [{ id: 1, title: "A", cover: null, episode: 1, at: new Date(now - 60_000).toISOString(), watching: true }, { id: 2, title: "B", cover: null, episode: 2, at: new Date(now + 60_000).toISOString(), watching: false }] };
  assert.deepEqual(plain(data.upcoming(snapshot, now)).map((item) => item.id), [2]);
  assert.deepEqual(plain(data.upcoming(null, now)), []);
});

test("rows grow to fill the widget when only a few shows are coming", () => {
  const layout = loadModule("src/widget/up-next-widget.tsx", {
    "react-native-android-widget": { FlexWidget: "FlexWidget", ImageWidget: "ImageWidget", OverlapWidget: "OverlapWidget", TextWidget: "TextWidget" },
    "./up-next-data": data, "../../assets/widget/up-next-wash.jpg": 1,
  }).upNextLayout;
  assert.deepEqual(plain(layout(180, 2)), { rows: 2, rowHeight: 58 });
  assert.deepEqual(plain(layout(180, 9)), { rows: 2, rowHeight: 58 });
  assert.deepEqual(plain(layout(260, 2)), { rows: 2, rowHeight: 84 });
  assert.deepEqual(plain(layout(400, 9)), { rows: 5, rowHeight: 63 });
  assert.deepEqual(plain(layout(400, 1)), { rows: 1, rowHeight: 84 });
});

test("sign-in populates Up Next directly from the library without opening the schedule", () => {
  const show = (id, hours, status) => ({ id, title: "Show " + id, status, nextEpisode: { episode: 4, airingAt: now / 1000 + hours * 3600 } });
  const rows = [show(1, 2, "planned"), show(2, 10, "watching"), show(3, -1, "watching"),
    show(4, 171, "watching"), show(5, 1, "completed"), { ...show(6, 2, "watching"), kind: "manga" }];
  const snapshot = data.librarySnapshot(rows, true, now);
  assert.equal(snapshot.signedIn, true);
  assert.deepEqual(plain(snapshot.items).map(i => i.id), [2, 1]);
  assert.equal(snapshot.items[0].at, entry(2, 10).at);
  assert.equal(data.librarySnapshot(null, true, now).unavailable, true);
  assert.equal(data.librarySnapshot([], true, now).unavailable, false);
  assert.equal(data.librarySnapshot(rows, false, now).items.length, 0);
});
