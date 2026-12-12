import type { ListPost } from "./anilist/activity";
import { readLocal, readLocalSync, updateLocal } from "./local-store";
import { currentUserId } from "./session";

// AniList sometimes publishes only the final number for a multi-episode save.
// Keep a small record of confirmed jumps without sending intermediate writes.
type Jump = { mediaId: number; from: number; to: number; at: number };
const KEY = "progress-jumps";

export function loadProgressJumps(userId: string) {
  return readLocal<Jump[]>(KEY, userId, []);
}

export function rememberProgressJump(userId: string, jump: Jump) {
  return updateLocal<Jump[]>(KEY, userId, [], (rows) => [jump, ...rows.slice(0, 99)]);
}

export function displayProgress(post: ListPost) {
  const { progress, user, status } = post;
  if (!progress || !/^\d+$/.test(progress) || user.id !== currentUserId()
    || !/^(?:re)?(?:watched episode|read chapter)$/i.test(status.trim())) return progress;
  const at = Date.parse(post.createdAt) / 1000;
  const jump = readLocalSync<Jump[]>(KEY, user.id)?.find((row) =>
    row.mediaId === post.media.id && row.to === Number(progress) && Math.abs(row.at - at) <= 5);
  return jump ? `${jump.from} - ${jump.to}` : progress;
}
