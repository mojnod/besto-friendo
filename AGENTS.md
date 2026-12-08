# Besto Friendo

Free, open-source Android app on AniList. **Zero backend cost:** no hosted server, database, edge function, push server, analytics service or paid API. Data and sign-in come from AniList's GraphQL API; everything else is computed or stored on the device. Reject designs that need a server.

# Native Android release validation

The user requires development-build testing before publishing any new native Android build to Play Console.

- Build and install an Expo development build with the native dependencies, SDK and native configuration intended for the release. Rebuild the development client when those inputs change.
- Exercise the native app on Android before publishing the store build. Check AniList sign-in (the besto://auth/callback redirect), authenticated content (Home, Library, Search and Profile, anime and manga), a library write that shows up on anilist.co, session persistence after fully closing and reopening, and the native features affected by the release.
- For auth or encrypted-storage changes, verify native encrypted write/read round trips of the session and authenticated AniList reads after restarting.
- For store upgrades, test an already signed-in older installation through the upgrade and a cold start before downloading any EAS Update.
- Record the tested source revision, device/emulator, development build and results. Unit tests, typecheck, a JavaScript export and Expo Go do not substitute for this development-build validation.
- If development-build checks fail or cannot be completed, report the remaining validation and do not publish the new native build to Play Console.

JavaScript-only EAS Updates remain a separate release path for compatible installed runtimes.
