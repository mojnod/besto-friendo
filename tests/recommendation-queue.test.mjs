import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const order = {};
vm.runInNewContext(compile("src/data/recommendation-order.ts"), { exports: order });
const pick = (id) => ({ anime: { id }, personalized: true });
const ids = (queue) => Array.from(queue.items, (item) => item.anime.id);
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };

function queueHarness(initial = [pick(1), pick(2), pick(3)], saved = null) {
  const hooks = [], calls = [];
  let cursor = 0, pending = [], focused = true, focusVersion = 0;
  let library = [];
  let fetcher = async () => initial;
  const changed = (before, deps) => !before || deps.some((dep, i) => dep !== before.deps[i]);
  const react = {
    useState(initial) { const i = cursor++; if (!(i in hooks)) hooks[i] = { value: initial }; return [hooks[i].value, (next) => { hooks[i].value = typeof next === "function" ? next(hooks[i].value) : next; }]; },
    useRef(initial) { const i = cursor++; return hooks[i] ?? (hooks[i] = { current: initial }); },
    useCallback(fn, deps) { const i = cursor++; if (changed(hooks[i], deps)) hooks[i] = { deps, fn }; return hooks[i].fn; },
    useMemo(fn, deps) { const i = cursor++; if (changed(hooks[i], deps)) hooks[i] = { deps, value: fn() }; return hooks[i].value; },
    useEffect(fn, deps) { const i = cursor++; if (changed(hooks[i], deps)) pending.push(() => { hooks[i]?.cleanup?.(); hooks[i] = { deps, cleanup: fn() }; }); },
  };
  const exports = {};
  vm.runInNewContext(compile("src/data/use-recommendation-queue.ts"), { exports, require: (name) => name === "react" ? react : name === "./app-data" ? { useLibraryData: () => ({ library }) } : name === "expo-router" ? { useFocusEffect: (fn) => react.useEffect(() => focused ? fn() : undefined, [fn, focusVersion]) } : name === "./recommendation-order" ? order : {
    readCachedHomeRecommendations: async () => saved,
    fetchHomeRecommendations: async (options) => { calls.push(options); return fetcher(); },
  } });
  let filters;
  const render = () => { cursor = 0; pending = []; const queue = exports.useRecommendationQueue(filters); pending.forEach((effect) => effect()); return queue; };
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); return render(); };
  return { render, settle, calls, filters(next) { filters = next; return render(); }, fetch: (next) => { fetcher = next; }, library: (next) => { library = next; return render(); }, focus(value) { focused = value; focusVersion++; return render(); }, unmount() { hooks.forEach((hook) => hook?.cleanup?.()); } };
}

for (const action of ["watchlist", "watched", "remove"]) {
  test(`${action} resolution requests replacement picks and keeps the remaining order`, async () => {
    const m = queueHarness(); m.render(); let q = await m.settle();
    m.fetch(async () => [pick(3), pick(4), pick(2), pick(1)]);
    const before = m.calls.length;
    q.resolve(1); q = m.render();
    assert.deepEqual(ids(q), [2, 3]);
    assert.equal(m.calls.length, before, "removing the card does not start a refill before the save");
    q.commit(2); q = await m.settle();
    assert.deepEqual(ids(q), [2, 3, 4]);
    assert.equal(m.calls.at(-1).force, true);
    assert.equal(q.loading, false);
  });
}

test("undo restores the original position even when a refill is pending", async () => {
  const m = queueHarness(); m.render(); let q = await m.settle();
  const next = deferred(); m.fetch(() => next.promise);
  q.resolve(2); q.commit(2); q = m.render(); assert.deepEqual(ids(q), [1, 3]);
  q.restore(pick(2)); q = m.render(); assert.deepEqual(ids(q), [1, 2, 3]);
  next.resolve([pick(3), pick(4), pick(2)]); q = await m.settle();
  assert.deepEqual(ids(q), [1, 2, 3, 4]);
});

test("a slower refill cannot overwrite newer actions or resurrect their picks", async () => {
  const m = queueHarness(); m.render(); let q = await m.settle();
  const first = deferred(), second = deferred();
  m.fetch(() => first.promise); q.resolve(1); q.commit(2);
  m.fetch(() => second.promise); q = m.render(); q.resolve(2); q.commit(1);
  second.resolve([pick(2), pick(5), pick(3), pick(1)]); q = await m.settle();
  assert.deepEqual(ids(q), [3, 5]);
  first.resolve([pick(1), pick(2), pick(4)]); q = await m.settle();
  assert.deepEqual(ids(q), [3, 5]);
});

test("a refill failure keeps current picks and exposes a retry", async () => {
  const m = queueHarness(); m.render(); let q = await m.settle();
  m.fetch(async () => { throw new Error("offline"); }); q.resolve(1); q.commit(2); q = await m.settle();
  assert.deepEqual(ids(q), [2, 3]); assert.match(q.error, /Try again/);
  m.fetch(async () => [pick(1), pick(4)]); await q.refresh({ force: true }); q = m.render();
  assert.deepEqual(ids(q), [2, 3, 4]); assert.equal(q.error, "");
});

test("emptying For You refills it without a reload, including while Quick Log is open", async () => {
  const m = queueHarness([pick(1)]); m.render(); let q = await m.settle();
  const next = deferred(); m.fetch(() => next.promise); q.resolve(1); q.commit(0);
  m.focus(false); next.resolve([pick(2)]); q = await m.settle();
  assert.deepEqual(ids(q), [2]);
  m.fetch(async () => [pick(1), pick(3)]); m.focus(true); q = await m.settle();
  assert.deepEqual(ids(q), [3]);
});

test("saved picks can paint while loading without replacing an already populated queue", async () => {
  const m = queueHarness([], [pick(1), pick(2)]), remote = deferred();
  m.fetch(() => remote.promise); m.render(); let q = await m.settle();
  assert.deepEqual(ids(q), [1, 2]);
  remote.resolve([pick(2), pick(3)]); q = await m.settle();
  assert.deepEqual(ids(q), [2, 3]);
});

test("adding a recommendation to the watchlist on Today removes it from Search and refills on return", async () => {
  const initial = Array.from({ length: 8 }, (_, i) => pick(i + 1));
  const m = queueHarness(initial); m.render(); await m.settle();
  m.focus(false);
  let q = m.library([{ id: 1, status: "planned" }]);
  assert.deepEqual(ids(q), [2, 3, 4, 5, 6, 7, 8], "a change on another page immediately hides the handled title");
  m.fetch(async () => [pick(3), pick(2), ...initial.slice(3), pick(9)]);
  m.focus(true); q = await m.settle();
  assert.deepEqual(ids(q), [2, 3, 4, 5, 6, 7, 8, 9], "remaining posters keep their order and the replacement fills the vacancy");
});

test("pull refresh reconciles recommendations handled elsewhere even before the library has loaded", async () => {
  const m = queueHarness(); m.render(); let q = await m.settle();
  m.fetch(async () => [pick(3), pick(2), pick(4)]);
  await q.refresh({ force: true, reconcile: true }); q = m.render();
  assert.deepEqual(ids(q), [2, 3, 4]);
  assert.equal(m.calls.at(-1).force, true);
  m.fetch(async () => []);
  await q.refresh({ force: true, reconcile: true }); q = m.render();
  assert.deepEqual(ids(q), [], "an empty fresh result must not preserve obsolete picks forever");
});

test("dismissals from Today disappear on the next Search visit without a local resolve call", async () => {
  const m = queueHarness(); m.render(); await m.settle(); m.focus(false);
  m.fetch(async () => [pick(2), pick(3), pick(4)]);
  m.focus(true); const q = await m.settle();
  assert.deepEqual(ids(q), [2, 3, 4]);
});

test("a cached or pending response cannot reintroduce a title added to the library elsewhere", async () => {
  const remote = deferred(), saved = deferred(), m = queueHarness([], saved.promise);
  m.fetch(() => remote.promise); m.render();
  m.library([{ id: 1, status: "planned" }, { id: 2, status: "completed" }]);
  saved.resolve([pick(1), pick(2), pick(3)]); let q = await m.settle();
  assert.deepEqual(ids(q), [3]);
  remote.resolve([pick(1), pick(2), pick(3), pick(4)]); q = await m.settle();
  assert.deepEqual(ids(q), [3, 4]);
});

test("a slower cache read still paints saved picks after an offline request fails", async () => {
  const saved = deferred(), m = queueHarness([], saved.promise);
  m.fetch(async () => { throw new Error("offline"); }); m.render();
  let q = await m.settle(); assert.match(q.error, /Try again/);
  saved.resolve([pick(1)]); q = await m.settle();
  assert.deepEqual(ids(q), [1]);
});

test("the selected format and genre survive every mark-and-refill action", async () => {
  const m = queueHarness(Array.from({length:8}, (_,i) => pick(i+1)));
  m.filters({format:"Shows",genre:"Drama"});
  let q = await m.settle();
  for (let id=1; id<=8; id++) {
    m.fetch(async () => Array.from({length:8}, (_,i) => pick(id+i+1)));
    q.resolve(id); q.commit(7); q=await m.settle();
    assert.equal(q.items.length,8);
    assert.equal(m.calls.at(-1).filters.format,"Shows");
    assert.equal(m.calls.at(-1).filters.genre,"Drama");
    assert.deepEqual(ids(q),Array.from({length:8}, (_,i)=>id+i+1));
  }
});

test("successful actions use the local reserve and failed actions restore their pick without a refill", async () => {
  const initial = Array.from({ length: 10 }, (_, index) => pick(index + 1));
  const m = queueHarness(initial);
  m.render();
  let q = await m.settle();
  const before = m.calls.length;
  q.resolve(1); q.commit(9);
  q = await m.settle();
  assert.equal(m.calls.length, before);
  assert.deepEqual(ids(q), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  q.resolve(3); q = m.render();
  assert.equal(q.pendingCount, 1);
  q.restore(pick(3), true); q = await m.settle();
  assert.equal(q.pendingCount, 0);
  assert.equal(m.calls.length, before);
  assert.deepEqual(ids(q), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("changing filters invalidates an older response and requests the new matching pool", async () => {
  const m=queueHarness(), old=deferred();
  m.fetch(()=>old.promise); m.filters({format:"Movies",genre:""});
  m.fetch(async()=>[pick(20),pick(21)]); m.filters({format:"Shows",genre:"Fantasy"});
  let q=await m.settle();
  assert.deepEqual(ids(q),[20,21]);
  old.resolve([pick(1)]); q=await m.settle();
  assert.deepEqual(ids(q),[20,21]);
  assert.equal(m.calls.at(-1).filters.genre,"Fantasy");
});
