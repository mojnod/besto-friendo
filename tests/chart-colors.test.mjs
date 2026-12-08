import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const { blendColors, overlapColor, withAlpha, FALLBACK_OVERLAP_COLOR } = loadModule("src/data/chart-colors.ts");

const channels = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
/** Hue in degrees, 0 to 360. */
function hue(hex) {
  const [r, g, b] = channels(hex).map((part) => part / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

test("the gold accent and the blue blend to a clear green, not a grey or a teal", () => {
  const blend = overlapColor("#FFCA4B", "#5AA9F0");
  const [r, g, b] = channels(blend);
  assert.ok(g > r && g > b, `green leads: ${blend}`);
  assert.ok(hue(blend) > 105 && hue(blend) < 145, `halfway between yellow (42) and blue (208): ${hue(blend)}`);
  assert.ok(g - Math.min(r, b) > 100, `saturated, not muddy: ${blend}`);
  assert.notEqual(blend, FALLBACK_OVERLAP_COLOR);
});

test("a blend sits between its parents' hues whichever way round they are given", () => {
  assert.equal(blendColors("#FFCA4B", "#5AA9F0"), blendColors("#5AA9F0", "#FFCA4B"));
  // Red and blue meet at purple, going the short way round the wheel, never through green.
  const purple = blendColors("#B32E37", "#5AA9F0");
  assert.ok(hue(purple) > 250 && hue(purple) < 310, `${purple} ${hue(purple)}`);
});

test("a colour that is not plain hex falls back to the old green instead of throwing", () => {
  assert.equal(overlapColor("rgba(255, 200, 75, 1)", "#5AA9F0"), FALLBACK_OVERLAP_COLOR);
  assert.equal(overlapColor("#FFF", "#5AA9F0"), FALLBACK_OVERLAP_COLOR);
  assert.equal(blendColors("nope", "#5AA9F0"), null);
});

test("a grey parent takes its hue from the other, rather than dragging the blend toward red", () => {
  const blend = blendColors("#808080", "#5AA9F0");
  assert.ok(hue(blend) > 190 && hue(blend) < 225, `${blend} ${hue(blend)}`);
});

test("withAlpha appends an alpha byte to hex and leaves anything else alone", () => {
  assert.equal(withAlpha("#FFCA4B", 1), "#FFCA4BFF");
  assert.equal(withAlpha("#FFCA4B", 0.5), "#FFCA4B80");
  assert.equal(withAlpha("#41434C", 0.3), "#41434C4D");
  assert.equal(withAlpha("#41434C", 7), "#41434CFF", "clamped");
  assert.equal(withAlpha("transparent", 0.5), "transparent");
});
