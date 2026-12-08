import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(file, "utf8");

test("Social's pages and tab underline keep their chosen tab when a redraw drops the animated position", () => {
  // Tapping Following moved the pages with an animation; a redraw as its feed loaded could drop that and leave the
  // pages and underline on Global while Following was chosen.
  const source = read("src/components/swipe-tabs.tsx");
  assert.match(source, /flexDirection: "row", transform: \[\{ translateX: -index \* width \}\] \}, pageStyle\]/);
  assert.match(source, /width: tabWidth, transform: \[\{ translateX: index \* tabWidth \}\] \}, indicatorStyle\]/);
});

test("the screen a Google sign-in returns to draws no header, so its route name never flashes up", () => {
  assert.match(read("src/app/_layout.tsx"), /<Stack\.Screen name="auth\/callback" options=\{\{ headerShown: false, animation: "none" \}\} \/>/);
});
