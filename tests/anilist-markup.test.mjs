import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadModule, reactMock } from "./helpers/chart-mocks.mjs";
import { compact, ourTokens } from "./helpers/anilist-tokens.mjs";

const text = loadModule("src/components/anilist-text.tsx", {
  react: reactMock,
  "react-native": { Linking: { openURL: async () => undefined } },
  "expo-router": { router: { push: () => undefined } },
  "../data/image-url": loadModule("src/data/image-url.ts"),
});
const fixture = JSON.parse(readFileSync(new URL("./fixtures/anilist-markup.json", import.meta.url), "utf8"));
const plain = (value) => JSON.parse(JSON.stringify(value));

// Each snippet is shown the way anilist.co shows it: the same words, with the same styles, links, line breaks,
// pictures, spoilers and centring.
for (const { category, raw, expected } of fixture.cases) {
  test(`${category}: ${JSON.stringify(raw)}`, () => {
    const parts = plain(text.parseAniListText(raw));
    assert.deepEqual(ourTokens(parts, text.isInlineSpoiler), compact(plain(expected)));
  });
}
