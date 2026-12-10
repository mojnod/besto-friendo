# Release testing log

Every native build must pass a development-build check before it goes to Play Console (AGENTS.md). One entry per
check, newest first. Unit tests, typecheck, a JavaScript export and Expo Go do not count.

## 2026-12-10 — 1.0.0 closed testing (versionCode 7 released; versionCode 8 queued)

- **Released to Google Play Closed Testing:** EAS `production` build `f0c8c013-f148-480e-b665-14129f4c7b38`, versionCode 7, from `a847ebb` (removed `@react-native-masked-view/masked-view`, AniList 30-RPM caching/batching, 10 bug fixes, redesigned Besto Type & share cards, compact Diary filters with date picker, faster similar-user search, optimized AniList CDN poster/avatar sizes, `removeClippedSubviews={false}` on image-heavy FlatLists, upgraded AniList bio rendering). Validated against EAS `development` build `1d69fd35-3c99-45e2-917d-bcf4cec0f55e` + live Metro reload before publishing.
- **Queued (pending dev-build validation before Play Console):** EAS `production` build `e5ba8b84-4403-4467-b5fc-c47d9cd01778`, versionCode 8, from `aa14fd8` (adds Profile pull-to-refresh, in-app Zenbu CSV importer, and removes `codeSigningCertificate` in `app.config.js` so free-tier unsigned EAS Updates work). Because `app.config.js` changed native update configuration, verify in a rebuilt dev build and test upgrading over a signed-in install before promoting versionCode 8 to Play Console.

## 2026-12-08 — 1.0.0 pre-release, first pass (cleared for Play: versionCode 3)

- **Source:** `main` at `4c42058` plus uncommitted changes: built-in AniList client ID, EAS project `@donjom/besto-friendo`,
  EAS Update URL and update signing certificate, tab-bar highlight fix; later the compact Appearance page with
  Besto as the only preset theme (the seven inherited themes removed; Theme Studio stays).
- **Build:** local development build (`expo run:android`, debug) from that config, installed over the previous dev build.
  Metro run with `EXPO_NO_DOTENV=1` so the built-in client ID is what the app uses, and `--private-key-path`.
- **Device:** Android emulator, Pixel 9 AVD.

| Check | Result |
|---|---|
| Upgrade over a signed-in install, then cold start | Pass: still signed in, Home loaded the account's data |
| Fully closed and reopened (second cold start) | Pass: still signed in |
| Home, Library, Search, Profile while signed in | Pass |
| Built-in client ID with no `.env.local` | Pass: the bundle falls back to it |
| Tab bar highlights the open tab | Failed (Library opened with Home lit), fixed, then passed for 6 taps across all tabs |
| Up Next widget after the upgrade | Pass: renders, tapping a show opens its page |
| Signed updates need Metro started with `--private-key-path` | Found; without it the dev build cannot load. README updated |
| AniList sign-in round trip (sign out, sign in) | Pass: the owner signed out and back in (AniList approved straight away from its remembered browser session, so no password was typed); Home, Library, Search and Profile then loaded the account, and a cold start stayed signed in. Code at this point also had the recap share cards, Bricolage Grotesque and the moving Besto Type gradient |
| Widget configuration screen (adding a new widget) | Pass: placed from the picker with data; the pencil opens the setup screen; Background off shows the wallpaper |
| App icon choices | Pass: Red logo applied, the app launched from the red icon, then switched back to Default |
| Haptics | Pass: fresh vibrator entries for the app on taps (`dumpsys vibrator_manager`) |
| Compact Appearance page | Pass: theme, app icons and both switches fit on one screen; Theme Studio card opens Theme Studio |
| Local release build (R8 + resource shrinking, `assembleRelease`, x86_64) | Pass: installed over the signed-in dev build, still signed in; Home, Community, Library, Search, Profile and Appearance load; a second cold start stays signed in; no crashes or JS errors in logcat |
| R8 memory | First local attempt failed with `OutOfMemoryError: Metaspace` at the default `MaxMetaspaceSize=512m`; passed with `-Dorg.gradle.jvmargs="-Xmx4096m -XX:MaxMetaspaceSize=1536m"`. Watch for it on EAS |
| EAS `production` build (the AAB that goes to Play) | Pass: build `f0b8d27b`, versionCode 3, from `20ee3bb`. The first attempt (`5a02cb63`) stopped on a runtime-version mismatch: `.easignore` was keeping `certs/certificate.pem` out of the upload, so the build would have shipped without update signing; fixed in `20ee3bb` and the upload archive checked. Device APKs made from the AAB with bundletool and installed over the signed-in dev build on the Pixel 9 emulator: still signed in; Home (new Continue Tracking), Library, Search, Profile and the year recap (gradient, Bricolage) load; a cold start stays signed in; no crash or JS error in logcat |
| Play download size (bundletool `get-size`, from the AAB) | arm64-v8a 21.7 MB, armeabi-v7a 20.7 MB, x86_64 22.2 MB |
| Store upgrade path | Not applicable to 1.0.0: there is no earlier store release to upgrade from |
| Header on the very first frame of a cold start | Minor: drawn under the status bar for about a second, then correct |
