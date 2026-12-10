/**
 * Help: every "How do I…" in Besto Friendo, searchable. Paths read the way the screens are labelled, so check them when
 * a screen moves.
 */
export type HelpAnswer = { category: string; question: string; answer: string };

export const HELP_ANSWERS: readonly HelpAnswer[] = [
  // Getting around
  { category: "Getting Around", question: "Where is everything?", answer: "The bar at the bottom has Home, Socials, Library, Search and Profile. Notifications are the bell at the top left, and Settings is the gear on your Profile." },
  { category: "Getting Around", question: "Where is Help?", answer: "Settings → Help." },
  { category: "Getting Around", question: "How do I go back?", answer: "Swipe in from the edge of the screen, or use your phone's back button." },
  { category: "Getting Around", question: "How do I get back to the top of a page?", answer: "Tap the Besto Friendo name at the top, or tap the tab you are already on." },
  { category: "Getting Around", question: "Where are the seasonal anime and charts?", answer: "On Home, use the tabs at the top: Today, Seasonal, Charts and Reviews. Seasonal also has this week's airing schedule." },

  // Rating and tracking
  { category: "Rating & Tracking", question: "How do I rate an anime or manga?", answer: "Open the title and tap \"Rate, log, add to list and more\", then slide to your score. To rate a run of titles quickly, use Quick Rate in Settings. Scores are saved to your AniList list." },
  { category: "Rating & Tracking", question: "How do I log an episode or chapter?", answer: "In your Library, the plus button on each show you are watching (or manga you are reading) adds the next episode or chapter. For dates, rewatches or a review, open the title's sheet and tap Log or review." },
  { category: "Rating & Tracking", question: "How do I add a title to my watchlist?", answer: "Open the title's sheet and tap Watchlist. It goes to Plan to Watch (or Plan to Read) in your Library and on your AniList list." },
  { category: "Rating & Tracking", question: "How do I write a review?", answer: "Open the title's sheet, tap Log or review, and write in the review box. Reviews are posted to AniList." },
  { category: "Rating & Tracking", question: "How do I remove a title from my library?", answer: "Open the title, open its sheet and tap Remove from library. It is removed from your AniList list too." },
  { category: "Rating & Tracking", question: "Do I need to import my list?", answer: "No. Besto Friendo uses your AniList list directly, so everything already on AniList is here. To bring a MyAnimeList list over, use Import from MyAnimeList in Settings. To bring a Zenbu CSV over while keeping decimal ratings, dates and favourites, use Import from Zenbu (CSV) in Settings or bestofriendo.com/import." },

  // Library and profile
  { category: "Library & Profile", question: "How do I switch between anime and manga?", answer: "Use the Anime | Manga switch at the top of your Library, or on a profile's Library and Analytics tabs." },
  { category: "Library & Profile", question: "How do I change my picture, banner or bio?", answer: "On AniList: Settings → AniList profile & settings opens the page. Your avatar, banner and About section show on your Besto Friendo profile." },
  { category: "Library & Profile", question: "How do I change my favourites?", answer: "On an anime or manga, open its sheet and tap Like. For a character, staff member or studio, tap the heart on their page or in Home → Charts → Characters. Favourites are saved to AniList and show on your profile's Overview." },
  { category: "Library & Profile", question: "Where are my stats?", answer: "On your Profile, open Analytics. It shows AniList's stats for your anime or manga, how you rate, what you watch and read, your activity, and your Season Recap and Year in Anime." },
  { category: "Library & Profile", question: "How do I change how my Library looks?", answer: "Settings → Library & search: poster size, whether your score or status shows, and more." },
  { category: "Library & Profile", question: "How do I share my profile?", answer: "On your Profile, tap the share button at the top." },

  // Social
  { category: "Social", question: "What's in Socials?", answer: "AniList activity: posts, anime and manga list updates, and forum threads. Following shows people you follow, Global shows everyone, and You shows your own. Use the Show menu to pick what you see." },
  { category: "Social", question: "How do I read the forum?", answer: "In Socials, choose Show → Forum Threads, then pick a category. Global lists every thread by its latest reply, Following lists threads you subscribe to on AniList, and You lists threads you started. Tap a thread to read and reply." },
  { category: "Social", question: "How do I follow someone?", answer: "Open their profile and tap Follow. It follows them on AniList too." },
  { category: "Social", question: "How do I write on someone's profile?", answer: "Open their profile, go to Activity, and write in the box at the top. It's posted as an AniList message on their profile." },
  { category: "Social", question: "How do I talk about an episode?", answer: "Open the anime and tap Discussion, or the chat bubble beside a show in your Library. It opens the episode's AniList forum thread when there is one. Watchers shows what members replied on their AniList updates that week; messages you send there are replies on your update, tagged with the episode." },
  { category: "Social", question: "How do I hide someone?", answer: "Open their profile or a post's menu (⋯) and choose Hide. Their posts are hidden on this phone and you unfollow them. Settings → Hidden members lists everyone you hid. To report someone, use AniList's website." },

  // Besto Type
  { category: "Besto Type", question: "What is my Besto Type?", answer: "Your taste as one of 12 archetypes, worked out on your phone from the titles you rated, finished or favourited on AniList. It appears once there are at least 10 of them." },
  { category: "Besto Type", question: "Where do I see my Besto Type?", answer: "On your Profile, on Home in Your Besto Type, and in Settings → Besto Type." },
  { category: "Besto Type", question: "What does the compatibility percentage mean?", answer: "On someone else's profile, it compares your Besto Type and your lists with theirs. Tap it for what you share and what they could get you into." },
  { category: "Besto Type", question: "How do I hide Your Besto Type on Home?", answer: "Settings → Home layout, then switch Your Besto Type off." },

  // Charts
  { category: "Charts", question: "What's in Charts?", answer: "Home → Charts shows AniList's top rated, most popular and trending anime and manga. Tap the filter button to narrow it by format, year or genre." },
  { category: "Charts", question: "How do I see the top characters?", answer: "Home → Charts, open the Chart menu and choose Characters. It lists the characters AniList members have favourited most. Tap one to open their best-known show." },
  { category: "Charts", question: "How do I favourite a character?", answer: "In Top Characters, tap the heart beside them. It's saved to your AniList favourites and appears on your profile. Tap it again to remove them." },
  { category: "Charts", question: "Where do the scores come from?", answer: "From AniList: each score is the average of AniList members' ratings." },

  // Settings
  { category: "Settings", question: "How do I change the theme?", answer: "Settings → Appearance. Besto Friendo has one house theme, and Theme Studio lets you build your own from any colours." },
  { category: "Settings", question: "How do I change the app icon?", answer: "Settings → Appearance → App Icon. Pick the logo or the wordmark, each in dark, white or red. The new icon shows once you leave the app." },
  { category: "Settings", question: "How do I turn haptics off?", answer: "Settings → Appearance → Haptics. Your phone's own touch feedback setting also applies." },
  { category: "Settings", question: "How do I turn off animations?", answer: "Settings → Appearance → Animations. If your phone's own setting asks for less motion, Besto Friendo follows it." },
  { category: "Settings", question: "How do I choose what notifications I get?", answer: "Settings → Notifications sets new-episode alerts for the shows you follow. Likes, replies, follows and messages come from AniList and show under the bell." },
  { category: "Settings", question: "How do I rearrange Home?", answer: "Settings → Home layout. Switch sections on or off and drag them into order." },

  // Account and privacy
  { category: "Account & Privacy", question: "Do I need a Besto Friendo account?", answer: "No. You sign in with AniList, and your AniList account is your profile. Besto Friendo has no servers of its own." },
  { category: "Account & Privacy", question: "How do I make my profile or list private?", answer: "Settings → AniList privacy opens AniList's settings, where you choose who sees your profile, activity and lists." },
  { category: "Account & Privacy", question: "How do I sign out?", answer: "Settings, scroll to the bottom, and tap Log out. It clears everything Besto Friendo kept on this phone." },
  { category: "Account & Privacy", question: "How do I delete my account or my data?", answer: "Your list, posts and account belong to AniList, so delete them in AniList's settings. To stop Besto Friendo using your account, revoke it at anilist.co/settings/apps." },

  // Help
  { category: "Something Wrong?", question: "Something isn't working. What do I do?", answer: "Pull down to refresh the page first. AniList is sometimes busy; if a page says so, wait a minute and try again." },
  { category: "Something Wrong?", question: "Why does a page say AniList is busy?", answer: "AniList limits how often each app can ask it for data. Besto Friendo spaces its requests out and reuses recent answers, but heavy use can still reach the limit for a minute." },
];

/** Answers matching every word of the search, in their order; all of them for an empty search. */
export function searchHelp(query: string, answers: readonly HelpAnswer[] = HELP_ANSWERS): HelpAnswer[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...answers];
  return answers.filter((item) => {
    const text = `${item.category} ${item.question} ${item.answer}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}
