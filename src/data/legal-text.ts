import type { LegalPage } from "./legal";

/** A legal document as headed sections of plain paragraphs. Keep docs/PRIVACY.md and docs/TERMS.md in step. */
export type LegalSection = { heading: string; paragraphs: string[] };
export type LegalDocument = { title: string; updated: string; sections: LegalSection[] };

export const LEGAL_TEXT: Record<LegalPage, LegalDocument> = {
  privacy: {
    title: "Privacy Policy",
    updated: "December 7, 2026",
    sections: [
      { heading: "The short version", paragraphs: [
        "Besto Friendo is a free, open-source app for AniList. It has no servers, no accounts of its own, no ads and no analytics. The developer never receives your data.",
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
      { heading: "Notifications", paragraphs: [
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
        "Questions, bug reports and copyright notices: donjom.dev@gmail.com, or Settings → Contact in the app.",
      ] },
      { heading: "Changes", paragraphs: [
        "If this policy changes, the new version ships with an app update and the date above changes.",
      ] },
    ],
  },
  terms: {
    title: "Terms of Use",
    updated: "December 7, 2026",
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
        "The app's source code is available under its open-source license. These terms cover the app as distributed; the license covers the code.",
      ] },
      { heading: "Contact", paragraphs: [
        "Questions, bug reports and copyright notices: donjom.dev@gmail.com, or Settings → Contact in the app.",
      ] },
      { heading: "Changes", paragraphs: [
        "These terms may change with an app update. The date above says when they last did.",
      ] },
    ],
  },
};
