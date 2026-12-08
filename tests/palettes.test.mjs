import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const source = ts.transpileModule(
  fs.readFileSync("src/design/palettes.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const exports = {};
vm.runInNewContext(source, { exports });
const { palettes, DEFAULT_PALETTE } = exports;
function luminance(hex) {
  const channels = hex
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}
test("the house theme is the only preset; everything else is made in Theme Studio", () => {
  assert.equal(DEFAULT_PALETTE, "classic");
  assert.deepEqual(Object.keys(palettes).sort(), ["classic"]);
});
for (const [key, theme] of Object.entries(palettes)) {
  test(`${key}: reading text, actions and hero text meet 4.5:1 contrast`, () => {
    const c = theme.colors;
    for (const background of [
      "background",
      "surface",
      "accentSoft",
      "secondarySurface",
      "warmSurface",
    ]) {
      for (const foreground of ["text", "muted", "accent"]) {
        assert.ok(
          contrast(c[foreground], c[background]) >= 4.5,
          `${foreground} on ${background}: ${contrast(c[foreground], c[background]).toFixed(2)}`,
        );
      }
    }
    for (const foreground of ["heroText", "heroMuted", "heroAccent"])
      assert.ok(contrast(c[foreground], c.hero) >= 4.5, foreground);
    assert.ok(contrast(c.accentText, c.accentFill ?? c.accent) >= 4.5, "button label");
    if (c.link) for (const background of ["background", "surface"]) assert.ok(contrast(c.link, c[background]) >= 4.5, `link on ${background}`);
  });
}
