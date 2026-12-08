// No imports, so it runs under node --test.

/**
 * The sentence an error carries, or `fallback`. Some errors arrive as plain objects with a message, not Error
 * instances, so `cause instanceof Error` alone sends every server refusal to the generic fallback
 * and hides why a save failed.
 */
export function messageOf(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (cause && typeof cause === "object" && "message" in cause) {
    const message = (cause as { message: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}
