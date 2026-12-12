import test from "node:test";
import assert from "node:assert/strict";
import { jsxRuntime, loadModule } from "./helpers/chart-mocks.mjs";

test("the shared AniList button keeps the screen's handler and disables repeated attempts", () => {
  const { AniListSignInButton } = loadModule("src/components/anilist-sign-in-button.tsx", {
    "react/jsx-runtime": jsxRuntime, "../design/ui": { Button: "Button" },
  });
  const onPress = () => {};
  const ready = AniListSignInButton({ onPress }).props;
  assert.equal(ready.title, "Sign in with AniList");
  assert.equal(ready.onPress, onPress);
  assert.equal(ready.disabled, false);
  assert.equal(AniListSignInButton({ onPress, disabled: true }).props.disabled, true);
  const busy = AniListSignInButton({ onPress, busy: true }).props;
  assert.equal(busy.disabled, true);
  assert.equal(busy.title, "Waiting for AniList…");
});
