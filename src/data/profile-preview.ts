// What the app already knows about a member at the moment someone taps them: their name and picture,
// as the list row showed them. The profile screen draws these at once, while it loads,
// so opening a profile shows who it is immediately rather than a blank placeholder.
export type ProfilePreview = { username: string; avatarUrl: string | null };

const previews = new Map<string, ProfilePreview>();
const MAX = 200;

export function rememberProfilePreview(userId: string | null | undefined, preview: ProfilePreview): void {
  if (!userId || !preview.username) return;
  previews.delete(userId);
  previews.set(userId, preview);
  // Oldest first in a Map: keep the most recent few hundred.
  while (previews.size > MAX) previews.delete(previews.keys().next().value as string);
}

export function getProfilePreview(userId: string | null | undefined): ProfilePreview | null {
  return userId ? previews.get(userId) ?? null : null;
}
