import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function brands() {
  const output = ts.transpileModule(fs.readFileSync("src/data/streaming-brands.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  // Bundled images become their path, enough to tell a logo from none.
  vm.runInNewContext(output, { exports, require: (path) => path });
  return exports;
}

test("a link's service is found from its address, subdomains included", () => {
  const { streamingBrand } = brands();
  assert.equal(streamingBrand("https://www.crunchyroll.com/series/GRDV0019R").name, "Crunchyroll");
  assert.equal(streamingBrand("https://tv.apple.com/show/x").name, "Apple TV");
  assert.equal(streamingBrand("https://play.max.com/show/x").name, "Max");
  assert.equal(streamingBrand("https://tubitv.com/series/300011").name, "Tubi", "Tubi's own domain, as Wikidata gives it");
  assert.equal(streamingBrand("https://www.amazon.co.uk/gp/video/detail/x").name, "Prime Video");
  assert.equal(streamingBrand("https://notcrunchyroll.com/x"), null, "a look-alike domain is not the service");
  assert.equal(streamingBrand("https://example.org/watch"), null);
  assert.equal(streamingBrand("not a link"), null);
});

test("seven services have a logo; the rest show their initial", () => {
  const { streamingBrand } = brands();
  assert.match(String(streamingBrand("https://www.netflix.com/title/1").logo), /assets\/streaming\/netflix\.png$/);
  const hulu = streamingBrand("https://www.hulu.com/series/x");
  assert.equal(hulu.logo, null);
  assert.equal(hulu.initial, "H");
  assert.equal(streamingBrand("https://www.disneyplus.com/series/x").initial, "D+");
});

test("a brand keeps its colour where it shows, and takes the text colour where it would vanish", () => {
  const { brandInk } = brands();
  const dark = { surface: "#1A1B1E", text: "#F4F2EE" }, light = { surface: "#FFFFFF", text: "#2A2A38" };
  assert.equal(brandInk("#000000", dark.surface, dark.text), dark.text, "Apple TV black on a dark theme");
  assert.equal(brandInk("#E50914", dark.surface, dark.text), "#E50914", "Netflix red on dark");
  assert.equal(brandInk("#FF5E00", light.surface, light.text), "#FF5E00", "Crunchyroll orange on light");
  assert.equal(brandInk("#FFF200", light.surface, light.text), light.text, "Pluto TV yellow on white");
  assert.equal(brandInk("#1CE783", light.surface, light.text), light.text, "Hulu green on white");
});
