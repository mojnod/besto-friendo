/**
 * A picture (or webm) link from a post or bio, as the phone can fetch it.
 *
 * Release builds of the app forbid plain http:// downloads (Android blocks cleartext traffic from API 28 on; only
 * debug and development builds allow it), so an http:// picture fails at once and never loads. Chrome shows the same
 * link on anilist.co because it upgrades http:// pictures on an https:// page to https:// (mixed-content
 * autoupgrade), so a picture that shows on the website is always served over https://. Do what Chrome does:
 * protocol-relative and http:// links become https://, and an explicit :80 port goes with the old scheme.
 */
export function normaliseImageUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  const plain = /^http:\/\/([^/?#]*)/i.exec(trimmed);
  if (!plain) return trimmed;
  const host = plain[1].replace(/:80$/, "");
  return `https://${host}${trimmed.slice(plain[0].length)}`;
}
