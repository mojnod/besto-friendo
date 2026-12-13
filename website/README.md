# bestofriendo.com

The app's website: a home page, generated Besto Type archetype pages (`archetypes/`), a zero-server Zenbu CSV importer (`import.html`), the privacy policy Play Console asks for (`privacy.html`), and (later) the Android App Links file. Plain HTML and CSS, no build step. Cloudflare Pages serves this folder as it is.

## Deploy (once)

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**, and pick this repository.
2. Build settings: framework preset **None**, build command **empty**, build output directory **`website`**.
3. After the first deploy: the project → **Custom domains** → add `bestofriendo.com`, then `www.bestofriendo.com`.
   Cloudflare adds the DNS records itself because the domain is on Cloudflare.
4. Optional: Rules → **Redirect Rules** → send `www.bestofriendo.com/*` to `https://bestofriendo.com/$1` (301).

Every push to the production branch redeploys; other branches get preview links.

## Before public launch

- Closed beta links are live in `index.html` (Google Group, Google Play Testing, Google Play, and Discord). When the public Play listing is live, replace the closed-beta copy in `index.html` and `scripts/archetype-pages.py`, and regenerate the archetype pages with `python scripts/archetype-pages.py`.
- Optional: for 1-click AniList sign-in on `import.html` (`/import`), register an AniList OAuth client with redirect URL `https://bestofriendo.com/import` and set `ANILIST_WEB_CLIENT_ID` in `website/import.html`.
- Add the GitHub Sponsors link (`https://github.com/sponsors/mojnod`) after GitHub approves the profile. Ko-fi is live at `https://ko-fi.com/bestofriendoapp`
  (`ko-fi.com/bestofriendo`, without "app", belongs to someone else).
- Set up **Email Routing** for `support@bestofriendo.com`; the site and privacy policy use that address.
- Play Console → **App content** → **Privacy policy**: `https://bestofriendo.com/privacy`.
- Re-read `privacy.html` whenever the app starts talking to a new service or storing something new.

## App Links (later)

To let `https://bestofriendo.com/...` links open the app, add `.well-known/assetlinks.json`:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.bestofriendo.app",
    "sha256_cert_fingerprints": ["<App signing key SHA-256 from Play Console → Setup → App signing>"]
  }
}]
```

Use the **app signing** key's fingerprint (Google re-signs Play builds), not the upload key's. The app also needs an
`autoVerify` intent filter for `https://bestofriendo.com` in `app.json` before Android trusts the link. That is a native
change, so it ships in a new build.

## Images

`img/` is generated from the app's brand art: `python scripts/website-assets.py`.

## Screenshots

The homepage shows the Today phone capture, the artwork-free Besto Type share card, the compatibility sheet and the Search emulator screenshot from img/screens/. The compatibility shot uses two synthetic libraries scored with the app’s engine in a Pixel 9 emulator preview. The hero pairs the blue Besto Type card and 80% compatibility example over the monochrome gradient from img/wash.jpg. At 860px and below only the type card appears in the hero. Keep personal details and character illustrations out of public screenshots. All archetype pages use the brand share card. Regenerate them with python scripts/archetype-pages.py after changing the taxonomy or homepage stylesheet version.
