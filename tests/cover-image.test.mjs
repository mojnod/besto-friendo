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
  const fade = {};
  vm.runInNewContext(transpile("src/components/fade-image.tsx"), { ...context, exports: fade, require: (name) => name === "react" ? react : name === "expo-image" ? { Image: "Image" } : name === "react/jsx-runtime" ? { jsx: (type, props, key) => ({ type, props, key }) } : name === "../design/image-recovery" ? recovery : name === "../design/motion" ? { useReducedMotion: () => false } : {} });
  const anilistImageUrl = {};
  vm.runInNewContext(transpile("src/design/anilist-image-url.ts"), { ...context, Number, exports: anilistImageUrl });
  const cover = {};
  vm.runInNewContext(transpile("src/components/cover-image.tsx"), { ...context, exports: cover, require: (name) => name === "react" ? react : name === "expo-image" ? { Image: "Image" } : name === "react/jsx-runtime" ? { jsx: (type, props, key) => ({ type, props, key }) } : name === "../design/image-recovery" ? recovery : name === "../design/anilist-image-url" ? anilistImageUrl : name === "./fade-image" ? fade : {} });

  const mountComponent = (renderElement, initialUri) => {
    const instance = { hooks: [], effects: [], cursor: 0, errors: 0, loads: 0, lastLoadEvent: null, lastErrorEvent: null, uri: initialUri };
    const render = (next = instance.uri, extraProps = {}) => {
      instance.uri = next;
      current = instance;
      instance.cursor = 0;
      const image = renderElement(next, instance, extraProps);
      while (instance.effects.length) instance.effects.shift()();
      current = null;
      return image;
    };
    return {
      render,
      errors: () => instance.errors,
      loads: () => instance.loads,
      lastLoadEvent: () => instance.lastLoadEvent,
      lastErrorEvent: () => instance.lastErrorEvent,
      unmount() { for (const hook of instance.hooks) hook?.cleanup?.(); },
    };
  };

  return {
    mount(uri = "https://cdn.example.test/1.jpg?v=2") {
      return mountComponent((next, instance) => cover.CoverImage({ uri: next, width: 80, style: {}, onError: () => instance.errors++, onLoad: () => instance.loads++ }), uri);
    },
    mountFade(uri = "https://cdn.example.test/fade.jpg", defaultProps = {}) {
      return mountComponent((next, instance, extraProps) => fade.FadeImage({
        source: next ? { uri: next } : undefined,
        style: {},
        ...defaultProps,
        ...extraProps,
        onError: (event) => { instance.errors++; instance.lastErrorEvent = event; defaultProps.onError?.(event); extraProps.onError?.(event); },
        onLoad: (event) => { instance.loads++; instance.lastLoadEvent = event; defaultProps.onLoad?.(event); extraProps.onLoad?.(event); },
      }), uri);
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
  assert.deepEqual(world.delays(), [30000], "only the new source has a pending deadline");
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
  assert.deepEqual(world.delays(), [30_000], "callbacks from the old attempt cannot settle or fail the new one; the restarted download is still watched for a stall");
  show(resumed);
  assert.equal(world.timers.size, 0);
});

test("an Android decode without a display callback settles and never times out to gray", () => {
  const world = imageWorld();
  const poster = world.mount();
  const first = poster.render();
  first.props.onLoad();
  assert.equal(world.timers.size, 0, "onLoad clears the pending watchdog even without onDisplay");
  world.advance(20_000);
  world.tick();
  assert.equal(poster.render().key, first.key, "loaded image is never unmounted after 15s");
  world.background();
  world.resume();
  assert.equal(poster.render().key, first.key, "loaded image is never remounted on app resume");
  assert.equal(poster.errors(), 0);
  assert.equal(world.timers.size, 0);
});

test("a displayed or loaded poster is never wiped by Android onLoadStart reattach or app resume", () => {
  const world = imageWorld();
  const poster = world.mount();
  const first = poster.render();
  show(first);
  first.props.onLoadStart();
  assert.equal(world.timers.size, 0, "reattaching a displayed image does not re-arm the 15s watchdog");
  world.advance(20_000);
  world.tick();
  assert.equal(poster.render().key, first.key, "reattached displayed image stays mounted after 15s");
  world.background();
  world.resume();
  assert.equal(poster.render().key, first.key, "reattached displayed image stays mounted on app resume");
  assert.equal(world.timers.size, 0);
});

test("a previously displayed URI remounted from cache stays visible without timing out, yet still retries on genuine error", () => {
  const world = imageWorld();
  const uri = "https://cdn.example.test/cached.jpg";
  const firstPoster = world.mount(uri);
  const first = firstPoster.render();
  first.props.onLoad();
  firstPoster.unmount();

  const remountedPoster = world.mount(uri);
  const cached = remountedPoster.render();
  assert.equal(world.timers.size, 0, "cached URI does not arm the 15s pending timeout");
  world.advance(20_000);
  world.tick();
  world.background();
  world.resume();
  assert.equal(remountedPoster.render().key, cached.key, "silent cached remount is never replaced with gray");

  remountedPoster.unmount();
  const evictedPoster = world.mount(uri);
  const evicted = evictedPoster.render();
  evicted.props.onError();
  assert.deepEqual(world.delays(), [1000], "a genuine error still schedules backoff recovery");
  world.tick();
  assert.notEqual(evictedPoster.render().key, evicted.key);
});

test("displayedUris stays bounded cleanly across more than 1000 displayed images", () => {
  const world = imageWorld();
  for (let i = 0; i < 1005; i++) {
    const poster = world.mount(`https://cdn.example.test/item-${i}.jpg`);
    poster.render().props.onLoad();
    poster.unmount();
  }
  assert.equal(world.timers.size, 0);
});

test("FadeImage defaults to normal priority, preserves low priority, retries errors, and never wipes loaded images", () => {
  const world = imageWorld();
  const card = world.mountFade("https://cdn.example.test/review.jpg");
  const first = card.render();
  assert.equal(first.props.priority, "normal");
  assert.equal(first.props.cachePolicy, "memory-disk");

  for (let failure = 1; failure <= 3; failure++) {
    card.render().props.onError({ error: `err-${failure}` });
    if (failure < 3) assert.equal(card.errors(), 0);
    world.tick();
  }
  assert.equal(card.errors(), 1, "caller hears onError after three failures with the last error payload");
  assert.deepEqual(card.lastErrorEvent(), { error: "err-3" });

  const retried = card.render();
  assert.notEqual(retried.key, first.key, "FadeImage remounts on retry");
  retried.props.onLoad({ source: { width: 640, height: 360 } });
  assert.equal(card.loads(), 1);
  assert.deepEqual(card.lastLoadEvent(), { source: { width: 640, height: 360 } });

  retried.props.onLoadStart();
  world.advance(20_000);
  world.tick();
  world.background();
  world.resume();
  assert.equal(card.render().key, retried.key, "loaded FadeImage is never wiped by reattach, timeout, or resume");

  const lowPriority = world.mountFade("https://cdn.example.test/markup.gif", { priority: "low" });
  assert.equal(lowPriority.render().props.priority, "low", "explicit priority='low' is preserved");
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

test("AniList CDN image URL optimizer picks smaller cover and avatar variants safely", () => {
  const imageUrl = {};
  vm.runInNewContext(transpile("src/design/anilist-image-url.ts"), { Number, exports: imageUrl });
  const cover = "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498-73IhOXpJZiMF.jpg";
  assert.equal(imageUrl.optimizeAniListCoverUrl(cover, 38), "https://s4.anilist.co/file/anilistcdn/media/anime/cover/small/bx16498-73IhOXpJZiMF.jpg");
  assert.equal(imageUrl.optimizeAniListCoverUrl(cover, 90), "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx16498-73IhOXpJZiMF.jpg");
  assert.equal(imageUrl.optimizeAniListCoverUrl(cover, 190), cover);
  assert.equal(imageUrl.optimizeAniListCoverUrl("https://example.com/a.jpg", 40), "https://example.com/a.jpg");

  const avatar = "https://s4.anilist.co/file/anilistcdn/user/avatar/large/b8103741-abc.png";
  assert.equal(imageUrl.optimizeAniListAvatarUrl(avatar, 40), "https://s4.anilist.co/file/anilistcdn/user/avatar/medium/b8103741-abc.png");
  assert.equal(imageUrl.optimizeAniListAvatarUrl(avatar, 84), avatar);
});

test("a hung download keeps restarting with longer waits, never showing the fallback", () => {
  const world = imageWorld();
  const poster = world.mount();
  let image = poster.render();
  const waits = [];
  for (let stall = 0; stall < 6; stall++) {
    waits.push(world.delays()[0]);
    world.tick();
    while (world.timers.size && poster.render().key === image.key) world.tick();
    const next = poster.render();
    assert.notEqual(next.key, image.key, `stall ${stall + 1} restarts the download`);
    image = next;
  }
  assert.deepEqual(waits, [30_000, 60_000, 120_000, 240_000, 240_000, 240_000]);
  assert.equal(poster.errors(), 0, "a stall is not a failure, so the gray fallback never shows");
  show(image);
  assert.equal(world.timers.size, 0);
});
