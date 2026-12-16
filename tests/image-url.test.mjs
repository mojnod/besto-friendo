import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const { normaliseImageUrl } = loadModule("src/data/image-url.ts");

test("http:// pictures are fetched over https://, as Chrome does on anilist.co", () => {
  // Release builds block cleartext downloads, so these never loaded in the app (reported on a profile bio and posts).
  assert.equal(normaliseImageUrl("http://mocha.my/api/shares/cCk9hiaHkUkatwaJyQq4UZldstgbFf_m/preview"), "https://mocha.my/api/shares/cCk9hiaHkUkatwaJyQq4UZldstgbFf_m/preview");
  assert.equal(normaliseImageUrl("http://i.ibb.co/m5tw3Y6L/HZi-VKv-Dak-AEnoq-W.jpg"), "https://i.ibb.co/m5tw3Y6L/HZi-VKv-Dak-AEnoq-W.jpg");
  assert.equal(normaliseImageUrl("HTTP://mayu.due.moe/get/@SSaket?theme=yuruyuri"), "https://mayu.due.moe/get/@SSaket?theme=yuruyuri");
  assert.equal(normaliseImageUrl("http://lastfm-recently-played.jeffreyca.workers.dev/svg?user=a&count=3"), "https://lastfm-recently-played.jeffreyca.workers.dev/svg?user=a&count=3");
});

test("the default http port goes with the scheme; other ports, paths and queries stay", () => {
  assert.equal(normaliseImageUrl("http://example.com:80/a.png"), "https://example.com/a.png");
  assert.equal(normaliseImageUrl("http://example.com:8080/a.png?x=1#y"), "https://example.com:8080/a.png?x=1#y");
  assert.equal(normaliseImageUrl("http://example.com"), "https://example.com");
  assert.equal(normaliseImageUrl("http://example.com?x=http://other"), "https://example.com?x=http://other");
});

test("https:// and protocol-relative links", () => {
  const https = "https://againc2g.pages.dev/api/card?url=s/track/23Wx&c1=rgb%2827,27,26%29&font=Georgia,serif";
  assert.equal(normaliseImageUrl(https), https);
  assert.equal(normaliseImageUrl("  https://files.catbox.moe/6944zg.gif "), "https://files.catbox.moe/6944zg.gif");
  assert.equal(normaliseImageUrl("//i.imgur.com/a.png"), "https://i.imgur.com/a.png");
});
