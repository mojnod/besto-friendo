import type { LegalPage } from "./legal";

/** A legal document as headed sections of plain paragraphs. See website/privacy.html for web-published legal docs. */
export type LegalSection = { heading: string; paragraphs: string[] };
export type LegalDocument = { title: string; updated: string; sections: LegalSection[] };

export const LEGAL_TEXT: Record<LegalPage, LegalDocument> = {
  privacy: {
    title: "Privacy Policy",
    updated: "December 13, 2026",
    sections: [
      { heading: "The short version", paragraphs: [
        "Besto Friendo is a free, open-source app for AniList. It has no servers, no accounts of its own, no ads and no developer-operated analytics. The developer never receives your data.",
        "When you sign in, the app talks to AniList on your behalf. Everything else it works out, such as your Besto Type, compatibility, score predictions and recommendations, is calculated on your phone.",
      ] },
      { heading: "What goes to AniList", paragraphs: [
        "Signing in uses AniList's own sign-in page. AniList gives the app an access token, which lets it read and change your AniList list, favourites, posts, replies, likes, follows and notifications when you ask it to.",
        "Anything you add, rate, post or follow is saved on your AniList account and is visible there according to your AniList privacy settings. AniList's privacy policy and terms apply to that data: anilist.co/terms.",
        "Titles, pictures, reviews and other public information are loaded from AniList's public API and image servers.",
      ] },
      { heading: "What stays on your phone", paragraphs: [
        "Your AniList access token, sealed with your phone's keystore.",
        "Copies of your list, feeds and profiles, kept so screens open quickly and work offline. Logging out clears them.",
        "Your settings, the members you hid, recommendations you dismissed and titles you skipped in Quick Rate.",
        "None of this is sent anywhere. Uninstalling the app removes all of it.",
      ] },
      { heading: "Other services the app talks to", paragraphs: [
        "AniList (graphql.anilist.co and AniList's image servers), for lists, titles, posts, media and account actions.",
        "Expo, the service that delivers app updates. When the app starts, it asks Expo whether a newer version is available (u.expo.dev). Like any web request, this shares your IP address and basic technical details such as the app version and platform, but does not include your AniList account or anything you do in the app.",
        "Picture and video hosts linked in posts. When a post contains an image, GIF or video thumbnail from a site such as Tenor, Giphy, Imgur, YouTube or Dailymotion, the app loads it from that site, which sees your IP address as it would in a web browser.",
        "Links you open go to your browser or the matching app.",
      ] },
      { heading: "Language identification and translation", paragraphs: [
        "Google Translate powers local translation through Google ML Kit. The SDK processes source text and results on this device. Translations are cached only in memory. If you choose to publish a translated draft, it goes to AniList like any other post.",
        "Language detection can run automatically on displayed text. Google receives model requests and diagnostic and usage metrics over HTTPS, including detected and configured languages, app and device information, installation identifiers, input and output sizes, SDK configuration, events, performance and errors. Google also documents remote configuration and installation diagnostics. See policies.google.com/privacy.",
        "In Settings, open Translation to turn off translation actions and automatic translation, change Wi-Fi preferences or remove downloaded models.",
      ] },
      { heading: "Notifications", paragraphs: [
        "Optional background checks read unread activity from AniList. Notifications can show names and activity types on the lock screen. Message bodies are omitted.",
        "New-episode alerts are scheduled by the app on your phone from AniList's airing times. No push server is involved. You can turn them off in the app's settings or your phone's settings.",
      ] },
      { heading: "Your choices", paragraphs: [
        "You can log out at any time, and revoke the app's access to your AniList account at anilist.co/settings/apps.",
        "To change or delete your AniList list, posts or account, use AniList's settings. The app keeps no copy of your data anywhere else.",
      ] },
      { heading: "Children", paragraphs: [
        "Besto Friendo is for people 13 and older, the same as AniList.",
      ] },
      { heading: "Contact", paragraphs: [
        "Questions, bug reports and copyright notices: support@bestofriendo.com, or Settings → Contact in the app.",
      ] },
      { heading: "Changes", paragraphs: [
        "If this policy changes, the new version ships with an app update and the date above changes.",
      ] },
    ],
  },
  terms: {
    title: "Terms of Use",
    updated: "December 9, 2026",
    sections: [
      { heading: "Using Besto Friendo", paragraphs: [
        "Besto Friendo is a free, open-source app for browsing and tracking anime and manga with your AniList account. You need to be 13 or older to use it.",
        "Besto Friendo is not made by or affiliated with AniList. Your AniList account, and everything you post or save through it, is also covered by AniList's terms at anilist.co/terms.",
      ] },
      { heading: "What you post", paragraphs: [
        "Posts, replies, reviews and messages you write are published on AniList under your account. Follow AniList's rules, respect other people, and do not post anything illegal, hateful, sexual involving minors, or that infringes someone's rights.",
        "Hiding a member only hides their posts on your phone. To report someone, use AniList's report tools on anilist.co.",
      ] },
      { heading: "Content from AniList", paragraphs: [
        "Titles, artwork, characters and reviews come from AniList and its contributors and belong to their owners. If you believe something infringes your copyright, report it to AniList, or contact the developer from the app's Copyright page.",
      ] },
      { heading: "No warranty", paragraphs: [
        "The app is provided as is, without warranties of any kind. It depends on AniList's service, which may change, limit or stop access at any time. The developer is not liable for any loss arising from using the app, to the extent the law allows.",
      ] },
      { heading: "Open source", paragraphs: [
        "The source code is licensed under the GNU General Public License v3.0 (GPL-3.0) at github.com/mojnod/besto-friendo. The Besto Friendo name, logo, and character artwork remain reserved under ASSETS-LICENSE.md.",
      ] },
      { heading: "Contact", paragraphs: [
        "Questions, bug reports and copyright notices: support@bestofriendo.com, or Settings → Contact in the app.",
      ] },
      { heading: "Changes", paragraphs: [
        "These terms may change with an app update. The date above says when they last did.",
      ] },
    ],
  },
};
