import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime, reactMock } from "./helpers/chart-mocks.mjs";

function setup({ reduced = false, ready = true } = {}) {
  const effects = [], timings = [], delays = [], values = [];
  let contexts = 0;
  class Value {
    constructor(value) { this.value = value; values.push(this); }
    setValue(value) { this.value = value; }
    stopAnimation() {}
    interpolate(config) { return { value: this, ...config }; }
  }
  const animation = () => ({ start() {}, stop() {} });
  const motion = loadModule("src/design/motion.tsx", {
    react: { ...reactMock, createContext: () => ({ id: contexts++ }), useContext: context => context.id === 0 ? reduced : ready, useEffect: effect => effects.push(effect) },
    "react/jsx-runtime": jsxRuntime,
    "react-native": {
      View: "View", Platform: { OS: "android" }, Easing: { cubic: "cubic", out: value => value },
      Animated: { Value, View: "AnimatedView", timing: (_, config) => { timings.push(config); return animation(); }, delay: ms => { delays.push(ms); return animation(); }, sequence: animation },
    },
  });
  return { motion, effects, timings, delays, values, flush: () => effects.forEach(effect => effect()) };
}

test("page entrances are short native animations and large lists cannot accumulate a long reveal delay", () => {
  const s = setup();
  const reveal = s.motion.Reveal({ index: 100, children: "content" });
  s.motion.StepTransition({ changeKey: "next", children: "page" });
  s.flush();
  assert.deepEqual(s.delays, [48]);
  assert.equal(s.timings.length, 2);
  assert.ok(s.timings.every(timing => timing.duration === 160 && timing.useNativeDriver && timing.isInteraction === false));
  assert.equal(reveal.props.style[1].opacity.outputRange[0], 0.65, "content stays visible while its entrance completes");
});

test("waiting for animation preferences never hides page content", () => {
  const s = setup({ ready: false });
  s.motion.Reveal({ children: "content" });
  s.motion.StepTransition({ changeKey: "page", children: "page" });
  s.flush();
  assert.ok(s.values.every(value => value.value === 1));
  assert.equal(s.timings.length, 0);
});

test("reduced motion makes page entrances immediately visible without delays", () => {
  const s = setup({ reduced: true });
  s.motion.Reveal({ index: 10, children: "content" });
  s.motion.StepTransition({ changeKey: "page", children: "page" });
  s.flush();
  assert.ok(s.values.every(value => value.value === 1));
  assert.equal(s.delays.length, 0);
  assert.equal(s.timings.length, 0);
});
