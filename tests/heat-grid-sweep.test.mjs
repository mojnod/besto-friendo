import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// The profile builds the page beside the one in view. Activity is read only when its tab is opened, so a grid on the
// Analytics page is "loading" for as long as the member sits on the Followers tab next to it. A sweep that looped
// regardless kept native animation running under Followers, which then scrolled badly. These guard that.
const source = fs.readFileSync("src/components/heat-grid.tsx", "utf8");

test("the loading sweep only runs while the grid's page is in view", () => {
  assert.match(source, /const sweeping = loading && active;/);
  assert.match(source, /useSweep\(sweeping\)/);
  assert.doesNotMatch(source, /useSweep\(loading\)/);
});

test("a loading grid on a page that is not in view sits dim and still", () => {
  assert.match(source, /reduced \|\| !sweeping \? 0\.55 : sweepOpacity\(sweep, position\)/);
});

test("nothing else loops an animation under a built-but-hidden profile page", () => {
  const motion = fs.readFileSync("src/components/chart-motion.tsx", "utf8");
  // useSweep is the one loop the charts own, and it only runs while its caller says `running`.
  assert.equal((motion.match(/Animated\.loop/g) ?? []).length, 1);
  assert.match(motion, /if \(!running \|\| reduced\) return;/);
});
