/** Only video URLs on YouTube hosts get thumbnails. Leave channels, playlists and lookalikes as links. */
export function youtubeVideoId(url: string): string | null {
  const match = /^https?:\/\/(?:www\.|m\.|music\.)?(youtu\.be|youtube\.com|youtube-nocookie\.com)\/([^?#\s]*)(?:\?([^#\s]*))?(?:#\S*)?$/i.exec(url);
  if (!match) return null;
  const [, host, path, query = ""] = match;
  const id = host.toLowerCase() === "youtu.be" ? path.replace(/\/$/, "")
    : path === "watch" ? /(?:^|&)v=([^&]+)/.exec(query)?.[1]
    : /^(?:shorts|embed|live)\/([^/]+)\/?$/.exec(path)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export const youtubeThumbnail = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
