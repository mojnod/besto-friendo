# Besto Friendo

**Anime • Fandom • Friends.** A free, open-source Android app for tracking anime and manga, finding your Besto Type and comparing taste with friends. It runs entirely on [AniList](https://anilist.co): your library, ratings, follows, activity and reviews live on your AniList account, and everything else (Besto Type, compatibility, score predictions, recommendations) is worked out on your phone.

There is no Besto Friendo server. Nothing costs money to keep running, and there are no Besto Friendo accounts: you sign in with AniList.

## Closed Beta & Community

Besto Friendo is currently in Android closed beta:

1. Join the [Google Group](https://groups.google.com/g/bestofriendo).
2. Opt in on [Google Play Testing](https://play.google.com/apps/testing/com.bestofriendo.app).
3. Install from [Google Play](https://play.google.com/store/apps/details?id=com.bestofriendo.app).

- Website: [bestofriendo.com](https://bestofriendo.com)
- Discord: [Join the Discord](https://discord.gg/v4PjpxPG97)

## What it does

- **Library for anime and manga**, synced both ways with your AniList lists: status, progress, score, rewatches/rereads, dates, favourites.
- **Besto Type**: 12 archetypes in four families (Thinkers, Feelers, Adventurers, Enthusiasts), with a primary and secondary type, a 12-axis taste distribution, fan-behaviour traits, and separate anime, manga and overall types. Computed from your AniList library on the device (`src/data/besto-type/`).
- **Compatibility** between any two AniList members: 35% shared ratings, 30% archetype similarity, 25% genre and theme preferences, 10% favourite titles and characters, plus what each of you could introduce to the other.
- **Score predictions and recommendations** from your own ratings and AniList's community data, on the device.
- **Social**: your AniList feed, posts, replies, likes, follows and follow requests, reviews and notifications. GIFs work the way AniList does them: paste a GIF link and it is posted as `img(url)` markup.
- **Airing alerts** for followed shows, scheduled as local notifications from AniList's airing schedule.
- Themes, home layout and other preferences stay on the phone.

## Run it

Node 24 and npm, from the repository root:

```sh
npm ci
npm start
```

### AniList client

Sign-in works out of the box: the app ships with Besto Friendo's own AniList client ID (`src/data/session.ts`). It is
public, so there is nothing to keep secret.

To sign in through a client of your own instead (for a fork, say): create one at
<https://anilist.co/settings/developer> with the redirect URL `besto://auth/callback`, copy `.env.example` to
`.env.local` and put its ID in `EXPO_PUBLIC_ANILIST_CLIENT_ID`. Restart Expo after changing it.

Sign-in uses AniList's implicit grant: AniList returns an access token valid for a year, which is stored on the phone encrypted with a key in the Android keystore (`src/data/secure-storage.ts`). There is no client secret and nothing to keep private. Signing out forgets the token on the phone; to revoke it, remove the app at <https://anilist.co/settings/apps>.

AniList allows about 30 requests a minute per client. `src/data/anilist/client.ts` paces requests, merges identical ones in flight and waits out `Retry-After` on a 429; `media-cache.ts` batches title lookups.

### Checks

```sh
npm run typecheck
npm run lint
npm test
npm run export:android
```

## Builds

**A development build** is the app with a developer menu, used instead of Expo Go (which cannot run the native sign-in redirect, encrypted storage or notifications):

```sh
eas build --platform android --profile development
```

Install the APK, then `npx expo start --private-key-path keys/private-key.pem` serves JavaScript to it from this
computer. The key is needed because builds verify update signatures (see "Signing updates"); without it the
development build shows "Failed to download remote update". A fork without `certs/` can drop the flag.

**A store build**, needed for any native change (a new native package, permissions, icon, splash, an Expo SDK upgrade):

```sh
eas build --platform android --profile production
```

Every native release must be tested in a development build first; see [AGENTS.md](AGENTS.md).

**A JavaScript-only fix** can go to installed apps with EAS Update:

```sh
eas update --channel production --platform android --message "What changed" --private-key-path keys/private-key.pem
```

The runtime version uses the `fingerprint` policy, so an update only reaches builds whose native code matches.

The Expo project is `@donjom/besto-friendo`; its ID is in `app.json`. A fork needs its own: remove `owner`,
`extra.eas.projectId` and `updates.url` from `app.json` and run `eas init`.

### Signing updates

Over-the-air updates are signed. `certs/certificate.pem` is committed and built into every app; a build that has it
runs only updates signed by the matching private key, so someone who got into the Expo account still could not push
code to phones. The private key is `keys/private-key.pem`, which git ignores. Publish with it:

```sh
eas update --channel production --platform android --message "What changed" --private-key-path keys/private-key.pem
```

**Back the private key up somewhere safe** (a password manager, say). If it is lost, the builds already installed can
never take another update; only a new store build with a new certificate fixes that. Never commit it or share it.

A fork that wants signed updates makes its own pair:
`npx expo-updates codesigning:generate --key-output-directory keys --certificate-output-directory certs --certificate-validity-duration-years 10 --certificate-common-name "Your app"`.

## Structure

- `src/app`: Expo Router screens.
- `src/data/anilist`: the AniList GraphQL client, media mapping, library reads and writes, media cache.
- `src/data/besto-type`: the Besto Type taxonomy and the on-device engine (types, traits, compatibility, score prediction, recommendation ranking). `engine.ts` is pure and tested on its own.
- `src/data/session.ts`: AniList sign-in and the stored session.
- `src/data/local-store.ts`: per-account data kept only on the phone (followed shows, past watch dates, themes, preferences).
- `src/design`: shared components, palettes and motion.
- `tests`: Node tests (`node --test`).

## Contributing

Issues and pull requests are welcome. Keep it free to run: no feature may need a hosted server or a paid API. AniList's [API terms](https://docs.anilist.co/guide/terms-of-use) apply to anything that reads its data.

## License

Besto Friendo's source code is licensed under the **GNU General Public License Version 3.0 (GPL-3.0)**; see [LICENSE](LICENSE).

Please note that the **Besto Friendo** name, app icons, logos, wordmarks, and **Besto Type character artwork** (`assets/brand/`, `assets/app-icons/`, `assets/besto-type/`, `website/img/`) are **All Rights Reserved** and excluded from the GPL v3.0 grant. See [ASSETS-LICENSE.md](ASSETS-LICENSE.md) for full details and rebranding requirements for forks and redistributions.

Besto Friendo is not affiliated with AniList.
