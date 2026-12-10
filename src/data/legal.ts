/**
 * Besto Friendo's Terms of Use and Privacy Policy ship inside the app (legal-text.ts): there is no website or server
 * to host them.
 */
export type LegalPage = "terms" | "privacy";

/** Where the developer can be reached: Contact, bug reports and copyright notices all go here. */
export const SUPPORT_EMAIL: string | null = "support@bestofriendo.com";
/** Copyright notices go to the same inbox. */
export const COPYRIGHT_EMAIL = SUPPORT_EMAIL;
/** Community Discord invite for feedback, support and beta updates. */
export const DISCORD_URL = "https://discord.gg/v4PjpxPG97";

/** A mailto link that opens a draft to the developer, or null when no address is set. */
export function supportMailto(subject = "Besto Friendo"): string | null {
  return SUPPORT_EMAIL ? `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}` : null;
}

/** A mailto link that opens a draft notice with the required parts listed for the sender to fill in. */
export function copyrightMailto(): string | null {
  if (!COPYRIGHT_EMAIL) return null;
  const body = [
    "Copyright takedown notice",
    "",
    "Your name, email and address or phone:",
    "The copyrighted work you say is infringed:",
    "Where it appears in Besto Friendo (the AniList link, if you have it):",
    "I believe in good faith that the use is not authorized by the copyright owner, its agent or the law.",
    "The information in this notice is accurate and, under penalty of perjury, I am the owner or authorized to act for the owner.",
    "Signature:",
  ].join("\n");
  return `mailto:${COPYRIGHT_EMAIL}?subject=${encodeURIComponent("Copyright takedown notice")}&body=${encodeURIComponent(body)}`;
}

/** The youngest age allowed. AniList's own terms set the same minimum. */
export const MIN_AGE = 13;
