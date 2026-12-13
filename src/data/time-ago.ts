/** "now", "5m", "3h", "2d", "4w", then a short date: compact enough to sit beside a name. */
export function timeAgo(at: string, now = Date.now(), t: (key: string) => string = key => key) {
  const seconds = Math.max(0, (now - Date.parse(at)) / 1000);
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return t("now");
  if (seconds < 3600) return t("{n}m").replace("{n}", String(Math.floor(seconds / 60)));
  if (seconds < 86400) return t("{n}h").replace("{n}", String(Math.floor(seconds / 3600)));
  if (seconds < 604800) return t("{n}d").replace("{n}", String(Math.floor(seconds / 86400)));
  if (seconds < 2419200) return t("{n}w").replace("{n}", String(Math.floor(seconds / 604800)));
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(seconds > 31536000 ? { year: "numeric" } : {}) });
}
