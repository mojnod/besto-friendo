# Release testing log

## 2026-12-16 — 1.1.1 (versionCode 11), cleared for Play

- **Source:** `6cfc2b6` (bump to 1.1.1). Native inputs differ from 1.1.0 (`ae85d06`) only in the version
  number; runtime `71fdcac8a193af97a2dc356ce0cfe0f8e31a2cc0`.
- **Store build:** EAS `production` build `d36e6738-8382-4b97-953d-fd48143e955f`, versionCode 11, from `6cfc2b6`.
- **Development builds:** local x86_64 debug builds after a fresh `expo prebuild`. 1.1.1 APK SHA-256
  `889ca482a9a4537517b06fc1e1e0682ea31ee1929f0762073b45e496dde2b857`; a matching 1.1.0 APK built from the same
  tree with the version set back to 1.1.0, for the upgrade check.
- **Device:** Android emulator, Pixel 9 AVD. Metro without `--private-key-path` (update signing was removed in `aa14fd8`).

| Check | Result |
|---|---|
| AniList sign-in through `besto://auth/callback` | Pass: the owner signed in on the 1.1.0 dev build |
| Upgrade 1.1.0 → 1.1.1 over the signed-in install, then cold start | Pass: still signed in, Home loaded the account's data |
| Fully closed and reopened (second cold start) | Pass: still signed in, showed the reverted progress |
| Home, Library, Search, Profile, anime and manga | Pass: Continue Tracking, Library Watching/Reading, Search results for both, Profile Overview |
| Library write shows on anilist.co | Pass: two quick taps on Tokyo Revengers' + saved progress 5 → 7 in one write; the API read back 7. Set back to 5 in the log sheet and read back 5 (score 7.8 unchanged). AniList keeps the activity entries |
| Rating Board drag | Pass: Kingdom dragged from 9.5 to 9.7 saved exactly 9.7 (read back from the API), dragged back to 9.5 and read back 9.5. Rows show every tenth of 10 Point Decimal |
| Rating slider in the log sheet | Pass: 1–10 in tenths, showed 7.8; closed without saving |
| Search filter row | Pass: scrolls sideways past Tag to Year, Season and Status |
| Title page Following and Threads | Pass: Frieren showed 5 followed users with scores in the owner's format, "Show all (25)", and 3 threads with views, replies and category |
| Profile Overview rating distribution and activity heat map | Pass: one bar per tenth, labels at whole numbers, average 8.4; 26-week heat map with active days and streak |
| JavaScript errors in Metro during the run | None, only existing require-cycle warnings |
| Not covered | Multi-select drag, hold-to-repeat and the unreleased-chapter dialog on device; widgets; a local R8 release build; upgrading a Play-signed install (the Play and dev builds have different signing keys) |

## 2026-12-13 — SDK 57 maintenance, partial validation

Local working tree based on `e12c054`, including translation, widget, type and dependency changes.
Lockfile SHA-256 `874A77E258F28E8D9E27E5F9C08278B356C81D1482CD8DD4C52B20EDEAA92743`.
Clean npm install and Expo Android prebuild in an isolated directory. Local x86_64 debug development APK
SHA-256 `FFED7A35B58B71BB7A641C76B0A55F4AF7C63D2E170D928A3BEC00E7F9CEB4A8`.
Pixel_10_Pro_Fold read-only emulator, fresh install. Cold launch through the development URL loaded Metro,
confirmed runtime `aa7f0a3e03135ebe066822df39c275b1455f0233` and rendered the signed-out welcome screen.
Android System UI briefly stopped responding on the emulator and recovered after waiting.

Expo Doctor 21/21, dependency check, npm audit, 824 tests, typecheck, lint and Android export passed.
The earlier EAS development APK uses the previous native dependencies. This smoke test does not clear
Play release. Signed-in upgrade, OAuth, authenticated reads, library write, session persistence and
feature-specific device checks remain outstanding.

Every native build must pass a development-build check before it goes to Play Console. One entry per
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
