import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const transpile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;

// Exercise the image lifecycle without a native device. Timers, the clock and AppState are
// controlled, and several posters can be mounted at once, since recovery is shared between them.
function imageWorld() {
  const timers = new Map();
  const listeners = new Set();
  let timerId = 0;
  let now = 1_000_000;
  let current = null;
  const appState = {
    currentState: "active",
    addEventListener: (_event, listener) => { listeners.add(listener); return { remove: () => listeners.delete(listener) }; },
  };
  const changeState = (state) => { appState.currentState = state; for (const listener of listeners) listener(state); };
  const react = {
    useState(initial) {
      const index = current.cursor++;
      if (!(index in current.hooks)) current.hooks[index] = initial;
      const hooks = current.hooks;
      return [hooks[index], (next) => { hooks[index] = typeof next === "function" ? next(hooks[index]) : next; }];
    },
    useRef(initial) {
      const index = current.cursor++;
      if (!(index in current.hooks)) current.hooks[index] = { current: initial };
      return current.hooks[index];
    },
    useCallback(callback, dependencies) {
      const index = current.cursor++;
      const previous = current.hooks[index];
      if (!previous || dependencies.some((value, i) => value !== previous.dependencies[i])) current.hooks[index] = { callback, dependencies };
      return current.hooks[index].callback;
    },
    useEffect(effect, dependencies) {
      const index = current.cursor++;
      const hooks = current.hooks;
      if (!dependencies || !hooks[index] || dependencies.some((value, i) => value !== hooks[index].dependencies[i])) {
        current.effects.push(() => {
          hooks[index]?.cleanup?.();
          const cleanup = effect();
          hooks[index] = { dependencies: dependencies ?? [], cleanup: typeof cleanup === "function" ? cleanup : undefined };
        });
      }
    },
  };
  react.useLayoutEffect = react.useEffect;
  const context = {
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay, due: now + delay }); return timerId; },
    clearTimeout: (id) => timers.delete(id),
    Date: { now: () => now },
    Set, Map, Array, Promise,
  };
  const recovery = {};
  vm.runInNewContext(transpile("src/design/image-recovery.ts"), { ...context, exports: recovery, require: (name) => name === "react" ? react : { AppState: appState, Platform: { OS: "android" } } });
  const cover = {};
  vm.runInNewContext(transpile("src/components/cover-image.tsx"), { ...context, exports: cover, require: (name) => name === "react" ? react : name === "expo-image" ? { Image: "Image" } : name === "react/jsx-runtime" ? { jsx: (type, props, key) => ({ type, props, key }) } : name === "../design/image-recovery" ? recovery : name === "./fade-image" ? { useMediaTransition: () => 0, markMediaSeen: () => undefined } : {} });

  return {
    mount(uri = "https://cdn.example.test/1.jpg?v=2") {
      const instance = { hooks: [], effects: [], cursor: 0, errors: 0, uri };
      const render = (next = instance.uri) => {
        instance.uri = next;
        current = instance;
        instance.cursor = 0;
        const image = cover.CoverImage({ uri: next, width: 80, style: {}, onError: () => instance.errors++ });
        while (instance.effects.length) instance.effects.shift()();
        current = null;
        return image;
      };
      return { render, errors: () => instance.errors, unmount() { for (const hook of instance.hooks) hook?.cleanup?.(); } };
    },
    /** Run the earliest pending timer. */
    tick() { const next = [...timers.entries()].sort((a, b) => a[1].due - b[1].due)[0]; if (next) { now = Math.max(now, next[1].due); timers.delete(next[0]); next[1].callback(); } },
    delays: () => [...timers.values()].map((timer) => timer.delay),
    advance(ms) { now += ms; },
    resume() { changeState("active"); },
    background() { changeState("background"); },
    timers,
  };
}

const show = (image) => { image.props.onLoad(); image.props.onDisplay(); };

test("failed posters keep retrying with growing gaps, and the fallback shows after the third failure", () => {
  const world = imageWorld();
  const poster = world.mount();
  const first = poster.render();
  assert.equal(first.props.cachePolicy, "memory-disk");
  assert.equal(first.props.allowDownscaling, true);
  const seen = [];
  let image = first;
  for (let failure = 1; failure <= 7; failure++) {
    image.props.onError();
    seen.push(world.delays()[0]);
    if (failure < 3) assert.equal(poster.errors(), 0);
    world.tick();
    const retry = poster.render();
    assert.notEqual(retry.key, image.key, "a retry remounts the image");
    assert.equal(retry.props.source.uri, first.props.source.uri, "the versioned source is kept");
    image = retry;
  }
  assert.deepEqual(seen, [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(poster.errors(), 1, "the caller hears onError once, at the third failure");
});

test("a recovered connection immediately wakes a small group, at most every 3 seconds", () => {
  const world = imageWorld();
  const [a, b] = [world.mount("https://cdn.example.test/a.jpg"), world.mount("https://cdn.example.test/b.jpg")];
  const keysBefore = [a.render(), b.render()].map((image) => image.key);
  a.render().props.onError();
  b.render().props.onError();
  world.advance(5_000);
  show(world.mount("https://cdn.example.test/c.jpg").render());
  assert.notEqual(a.render().key, keysBefore[0], "a retried immediately");
  assert.notEqual(b.render().key, keysBefore[1], "b retried immediately");
  assert.ok(!world.delays().includes(1000), "their backoff timers were cancelled");
  // a fails again straight away; another load within 3 seconds does not hammer it.
  a.render().props.onError();
  const keyA = a.render().key;
  show(world.mount("https://cdn.example.test/d.jpg").render());
  assert.equal(a.render().key, keyA, "throttled");
  world.advance(3_000);
  show(world.mount("https://cdn.example.test/e.jpg").render());
  assert.notEqual(a.render().key, keyA, "woken again after the interval");
});

test("a broken link stops after 8 failures and receives a new bounded retry window on resume", () => {
  const world = imageWorld();
  const poster = world.mount();
  for (let failure = 1; failure <= 8; failure++) {
    poster.render().props.onError();
    if (failure < 8) world.tick();
  }
  assert.equal(world.timers.size, 0, "no more scheduled retries");
  const key = poster.render().key;
  world.background();
  world.resume();
  const resumed = poster.render();
  assert.notEqual(resumed.key, key, "resume tries it again");
  resumed.props.onError();
  assert.deepEqual(world.delays(), [1000], "a transient error after resume does not immediately exhaust the budget");
  assert.equal(poster.errors(), 1, "a visible fallback is only reported once until the image displays");
});

test("a failed poster recovers when the app resumes; loaded posters are left alone", () => {
  const world = imageWorld();
  const poster = world.mount();
  const first = poster.render();
  first.props.onError();
  world.background();
  world.resume();
  assert.equal(world.timers.size, 0);
  const resumed = poster.render();
  assert.notEqual(resumed.key, first.key);
  show(resumed);
  world.background();
  world.resume();
  assert.equal(poster.render().key, resumed.key, "loaded posters do not restart on every resume");
});

test("changing the source or leaving the screen cancels pending retries", () => {
  const world = imageWorld();
  const poster = world.mount();
  poster.render().props.onError();
  const next = poster.render("https://cdn.example.test/2.jpg?v=3");
  assert.deepEqual(world.delays(), [15000], "only the new source has a pending deadline");
  next.props.onError();
  assert.deepEqual(world.delays(), [1000], "a new poster gets its own retry budget");
  poster.unmount();
  assert.equal(world.timers.size, 0);
  const key = poster.render().key;
  world.resume();
  assert.equal(poster.render().key, key, "an unmounted poster is not woken by resume");
});


test("a recovery burst retries at most four posters per interval and cancels queued unmounts", () => {
  const world = imageWorld();
  const posters = Array.from({ length: 17 }, (_, i) => world.mount(`https://cdn/${i}.jpg`));
  const before = posters.map((poster) => { const image = poster.render(); image.props.onError(); return image.key; });
  show(world.mount("https://cdn/ok.jpg").render());
  const changed = () => posters.filter((poster, i) => poster.render().key !== before[i]).length;
  assert.equal(changed(), 4);
  posters[16].unmount();
  for (const expected of [8, 12, 16]) { world.tick(); assert.equal(changed(), expected); }
  posters.slice(0, 16).forEach((poster) => show(poster.render()));
  assert.equal(world.timers.size, 0);
});

test("background retries wait for foreground and resume in batches", () => {
  const world = imageWorld();
  const posters = Array.from({ length: 9 }, (_, i) => world.mount(`https://cdn/${i}.jpg`));
  const before = posters.map((poster) => { const image = poster.render(); image.props.onError(); return image.key; });
  world.background();
  while (world.timers.size) world.tick();
  assert.ok(posters.every((poster, i) => poster.render().key === before[i]));
  world.resume();
  assert.equal(posters.filter((poster, i) => poster.render().key !== before[i]).length, 4);
  world.tick(); world.tick();
  assert.ok(posters.every((poster, i) => poster.render().key !== before[i]));
});

test("foreground recovery retries a gray image that never sent a callback", () => {
  const world = imageWorld();
  const poster = world.mount();
  const first = poster.render();
  world.background();
  assert.equal(world.timers.size, 0, "the pending watchdog pauses in the background");
  world.advance(60_000);
  world.resume();
  const resumed = poster.render();
  assert.notEqual(resumed.key, first.key);
  first.props.onDisplay();
  first.props.onError();
  assert.deepEqual(world.delays(), [15000], "callbacks from the old attempt cannot settle or fail the new one");
  show(resumed);
  assert.equal(world.timers.size, 0);
});

test("an Android decode without a display callback times out and retries", () => {
  const world = imageWorld();
  const poster = world.mount();
  const first = poster.render();
  first.props.onLoad();
  assert.deepEqual(world.delays(), [15000]);
  world.tick();
  assert.deepEqual(world.delays(), [1000]);
  world.tick();
  const retried = poster.render();
  assert.notEqual(retried.key, first.key);
  show(retried);
  assert.equal(world.timers.size, 0);
});

test("a previously displayed source can recover if Android starts loading it again", () => {
  const world = imageWorld();
  const poster = world.mount();
  const first = poster.render();
  show(first);
  first.props.onLoadStart();
  world.background();
  world.resume();
  const resumed = poster.render();
  assert.notEqual(resumed.key, first.key);
  show(resumed);
  assert.equal(world.timers.size, 0);
});

test("a pending image that displays before its foreground batch is kept", () => {
  const world = imageWorld();
  const posters = Array.from({ length: 6 }, (_, i) => world.mount(`https://cdn/${i}.jpg`));
  const before = posters.map((poster) => poster.render());
  world.background();
  world.resume();
  assert.equal(posters.slice(0, 4).filter((poster, i) => poster.render().key !== before[i].key).length, 4);
  show(before[4]);
  world.tick();
  assert.equal(posters[4].render().key, before[4].key);
  assert.notEqual(posters[5].render().key, before[5].key);
});
