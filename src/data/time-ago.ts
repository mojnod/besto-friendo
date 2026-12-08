/** "now", "5m", "3h", "2d", "4w", then a short date: compact enough to sit beside a name. */
export function timeAgo(at: string, now = Date.now()) {
  const seconds = Math.max(0, (now - Date.parse(at)) / 1000);
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  if (seconds < 2419200) return `${Math.floor(seconds / 604800)}w`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(seconds > 31536000 ? { year: "numeric" } : {}) });
}
