/**
 * The last few things the member searched for, newest first, kept on this device. A search is
 * remembered when it is submitted or when a result is opened, not on every keystroke.
 */
export const RECENT_SEARCHES_MAX = 8;
const MIN_LENGTH = 2;
const MAX_LENGTH = 60;

/** `query` moved to the front of `recent`; the same words in different case count as one search. */
export function addRecentSearch(recent: readonly string[], query: string): string[] {
  const term = query.trim().replace(/\s+/g, " ").slice(0, MAX_LENGTH);
  if (term.length < MIN_LENGTH) return [...recent];
  const key = term.toLowerCase();
  return [term, ...recent.filter((item) => item.toLowerCase() !== key)].slice(0, RECENT_SEARCHES_MAX);
}

export function removeRecentSearch(recent: readonly string[], query: string): string[] {
  const key = query.trim().toLowerCase();
  return recent.filter((item) => item.toLowerCase() !== key);
}

/** What was stored, as a clean list. Anything unreadable is an empty list. */
export function parseRecentSearches(stored: unknown): string[] {
  if (!Array.isArray(stored)) return [];
  return stored.filter((item): item is string => typeof item === "string" && item.trim().length >= MIN_LENGTH)
    .map((item) => item.trim().slice(0, MAX_LENGTH)).slice(0, RECENT_SEARCHES_MAX);
}
