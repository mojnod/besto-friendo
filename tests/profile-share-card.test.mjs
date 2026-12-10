import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const file = "src/components/profile-share-card.tsx";
const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const profile = { id: "42", name: "Kira", avatar: "https://s4.anilist.co/file/avatar.png", siteUrl: "https://anilist.co/user/Kira/" };
const type = { primary: { id: "mastermind", name: "The Mastermind" }, secondary: { id: "lorekeeper", short: "Lorekeeper" }, confidence: "confident", axes: { plot: 80 } };
const tick = () => new Promise(setImmediate);

function setup({ width = 400, height = 860, left = 0, right = 0, runEffects = false } = {}) {
  const exports = {}, hooks = [], effects = [], pendingEffects = [], timers = new Map(), shared = [], captures = [];
  let cursor = 0, nextTimerId = 1;
  const jsx = (type, props) => ({ type, props });
  const modules = {
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    react: {
      useEffect(fn, deps) {
        if (!runEffects) return;
        const i = cursor++;
        const prev = effects[i];
        const changed = !prev || !deps || deps.some((dep, index) => dep !== prev.deps[index]);
        if (changed) pendingEffects.push(() => { prev?.cleanup?.(); effects[i] = { deps, cleanup: fn() }; });
      },
      useRef(value) { const i = cursor++; return hooks[i] ??= { current: value }; },
      useState(value) { const i = cursor++; if (!(i in hooks)) hooks[i] = value; return [hooks[i], (next) => { hooks[i] = typeof next === "function" ? next(hooks[i]) : next; }]; },
    },
    "react-native": { Modal: "Modal", Platform: { OS: "android" }, Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", View: "View", StyleSheet: { absoluteFill: {} }, Share: { share: async (content) => { shared.push({ link: content.message }); } }, useWindowDimensions: () => ({ width, height }) },
    "react-native-safe-area-context": { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeAreaView", useSafeAreaInsets: () => ({ left, right }) },
    "expo-image": { Image: "Image" },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "@react-native-masked-view/masked-view": { default: "MaskedView" },
    "expo-sharing": { isAvailableAsync: async () => true, shareAsync: async (uri, options) => { shared.push({ uri, mimeType: options.mimeType }); } },
    "react-native-view-shot": { captureRef: async (ref, options) => { captures.push({ node: ref.current, ...options }); return "file:///profile.png"; } },
    "../design/besto-wash": { BestoWash: "BestoWash", lift: (color) => color },
    "../design/fonts": { heavy: () => ({}) },
    "../design/ui": { Icon: "Icon", useUI: () => ({ c: {}, s: {} }) },
    "./archetype-art": { ARCHETYPE_TINT: { lorekeeper: "#C79A6E" }, ArchetypeArt: "ArchetypeArt" },
    "./besto-type-card": { TypeRadar: "TypeRadar", familyColor: () => "#A489E0" },
    "./wordmark": { Wordmark: "Wordmark" },
  };
  vm.runInNewContext(source, {
    exports,
    require: (name) => modules[name],
    setTimeout: (fn, delay) => { const id = nextTimerId++; timers.set(id, { fn, delay }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
  });
  return {
    ...exports,
    shared,
    captures,
    render(fn, props) {
      cursor = 0;
      pendingEffects.length = 0;
      const tree = fn(props);
      while (pendingEffects.length) pendingEffects.shift()();
      return tree;
    },
    runTimers(delay) {
      for (const [id, timer] of [...timers]) {
        if (delay == null || timer.delay <= delay) {
          timers.delete(id);
          timer.fn();
        }
      }
    },
    timerDelays: () => [...timers.values()].map((timer) => timer.delay),
  };
}

function walk(value) {
  return Array.isArray(value) ? value.flatMap(walk) : value?.props ? [value, ...walk(value.props.children)] : [value];
}
const byType = (tree, name) => walk(tree).find((node) => node?.type === name || node?.type?.name === name);
const button = (tree, label) => walk(tree).find((node) => node?.type?.name === "ProfileShareButton" && node.props.label === label);

test("the card pairs the AniList identity with the Besto Type, actual radar, primary character, and still wash", () => {
  const { ProfileShareCard } = setup();
  const card = ProfileShareCard({ profile, type, width: 270, viewRef: {}, avatarVisible: true });
  assert.equal(card.props.style.height, 480);
  assert.equal(byType(card, "Image").props.source.uri, profile.avatar);
  const character = byType(card, "ProfileShareCharacter");
  const mask = character.type(character.props);
  assert.equal(mask.type, "MaskedView");
  assert.equal(mask.props.maskElement.props.colors.at(-1), "#00000000");
  assert.equal(byType(mask, "ArchetypeArt").props.id, "mastermind");
  const radar = byType(card, "TypeRadar");
  assert.equal(radar.props.axes, type.axes);
  assert.equal(radar.props.overArtwork, true);
  assert.notEqual(radar.props.labels, false);
  assert.equal(byType(card, "BestoWash").props.still, true);
  const content = walk(card).filter((node) => typeof node === "string").join("");
  for (const text of ["Kira", "The Mastermind", "× Lorekeeper", "anilist.co/user/Kira/"]) assert.ok(content.includes(text), text);
});

test("on a short phone, the story uses the safe screen width and the share buttons stay outside the scroll view", () => {
  const app = setup({ width: 360, height: 560, left: 12 });
  const modal = app.ProfileShareModal({ profile, besto: { overall: type }, visible: true, onClose() {} });
  assert.equal(modal.props.presentationStyle, "fullScreen");
  const content = byType(modal, "ProfileShareContent");
  const preview = app.render(content.type, content.props);
  const scroll = byType(preview, "ScrollView");
  const canvas = byType(scroll, "ProfileShareCard");
  const { style } = app.ProfileShareCard(canvas.props).props;
  assert.equal(style.width, 348);
  assert.equal(style.height / style.width, 16 / 9);
  assert.equal(scroll.props.removeClippedSubviews, false);
  assert.equal(button(scroll, "Share link"), undefined);
  assert.ok(button(preview, "Share link"));
});

test("sharing waits for the artwork and avatar, captures one story PNG, and also offers the AniList link", async () => {
  const app = setup();
  const modal = app.ProfileShareModal({ profile, besto: { overall: type }, visible: true, onClose() {} });
  const content = byType(modal, "ProfileShareContent");
  let preview = app.render(content.type, content.props);
  assert.ok(button(preview, "Preparing card…").props.disabled);
  const canvas = byType(preview, "ProfileShareCard").props;
  canvas.viewRef.current = "profileCanvas";
  canvas.onLayout();
  canvas.onWashReady();
  canvas.onArtReady();
  canvas.onRadarReady();
  preview = app.render(content.type, content.props);
  assert.ok(button(preview, "Preparing card…").props.disabled);
  canvas.onAvatarDisplay();
  preview = app.render(content.type, content.props);
  const share = button(preview, "Share image");
  assert.equal(share.props.disabled, false);
  share.props.onPress();
  share.props.onPress();
  await tick();
  assert.deepEqual(app.captures, [{ node: "profileCanvas", format: "png", result: "tmpfile", width: 1080, height: 1920 }]);
  preview = app.render(content.type, content.props);
  button(preview, "Share link").props.onPress();
  await tick();
  assert.deepEqual(app.shared, [{ uri: "file:///profile.png", mimeType: "image/png" }, { link: profile.siteUrl }]);
});

test("a missing avatar and unavailable Besto Type still yield a profile card with an AniList URL", () => {
  const app = setup();
  const identity = { ...profile, avatar: null, siteUrl: "" };
  const content = byType(app.ProfileShareModal({ profile: identity, besto: null, visible: true, onClose() {} }), "ProfileShareContent");
  const props = byType(app.render(content.type, content.props), "ProfileShareCard").props;
  props.onLayout();
  props.onWashReady();
  const result = app.render(content.type, content.props);
  assert.equal(button(result, "Share image").props.disabled, false);
  assert.equal(props.avatarVisible, false);
  assert.equal(props.type, null);
  assert.equal(app.profileCardLink(identity), "https://anilist.co/user/Kira");
});

test("readiness falls back after 4 seconds if expo-image does not report display after layout", () => {
  const app = setup({ runEffects: true });
  const modal = app.ProfileShareModal({ profile: { ...profile, avatar: null }, besto: { overall: type }, visible: true, onClose() {} });
  const content = byType(modal, "ProfileShareContent");
  let preview = app.render(content.type, content.props);
  assert.deepEqual(app.timerDelays(), []);
  byType(preview, "ProfileShareCard").props.onLayout();
  preview = app.render(content.type, content.props);
  assert.ok(button(preview, "Preparing card…").props.disabled);
  assert.deepEqual(app.timerDelays(), [4000]);
  app.runTimers(4000);
  preview = app.render(content.type, content.props);
  assert.equal(button(preview, "Share image").props.disabled, false);
});

test("artwork error cancels the 4-second readiness fallback and keeps sharing disabled", () => {
  const app = setup({ runEffects: true });
  const modal = app.ProfileShareModal({ profile: { ...profile, avatar: null }, besto: { overall: type }, visible: true, onClose() {} });
  const content = byType(modal, "ProfileShareContent");
  let preview = app.render(content.type, content.props);
  byType(preview, "ProfileShareCard").props.onLayout();
  preview = app.render(content.type, content.props);
  assert.deepEqual(app.timerDelays(), [4000]);
  byType(preview, "ProfileShareCard").props.onArtworkError();
  preview = app.render(content.type, content.props);
  assert.deepEqual(app.timerDelays(), []);
  assert.equal(button(preview, "Image unavailable").props.disabled, true);
});
