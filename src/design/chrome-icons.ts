/** Matched Octicons artwork with ~2dp outlines at the navbar/header render sizes. */
export const CHROME_ICON_SOURCES = {
  home: require("../../assets/icons/octicons/home-fill-24.svg"),
  "home-outline": require("../../assets/icons/octicons/medium/home-24.svg"),
  people: require("../../assets/icons/octicons/medium/people-24.svg"),
  "people-outline": require("../../assets/icons/octicons/medium/people-24.svg"),
  library: require("../../assets/icons/octicons/medium/library-24.svg"),
  "library-outline": require("../../assets/icons/octicons/medium/library-24.svg"),
  search: require("../../assets/icons/octicons/medium/search-24.svg"),
  "search-outline": require("../../assets/icons/octicons/medium/search-24.svg"),
  person: require("../../assets/icons/octicons/person-fill-24.svg"),
  "person-outline": require("../../assets/icons/octicons/medium/person-24.svg"),
  "notifications-outline": require("../../assets/icons/octicons/medium/bell-24.svg"),
} as const;

export type ChromeIconName = keyof typeof CHROME_ICON_SOURCES;
