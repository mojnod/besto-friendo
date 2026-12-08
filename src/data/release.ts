import { getOneMedia } from "./anilist/media-cache";

export { isUnreleased } from "./anime-phase";

export const UNRELEASED_MESSAGE = "This title has not been released yet. You can add it to your Planning list; ratings and progress open once it's out.";

/**
 * Whether a title has yet to come out, from AniList's release status. When AniList cannot be reached this says
 * false: the check must never stop a real rating.
 */
export async function titleIsUnreleased(id: number): Promise<boolean> {
  try {
    const media = await getOneMedia(id);
    return media?.releaseStatus === "NOT_YET_RELEASED";
  } catch {
    return false;
  }
}
