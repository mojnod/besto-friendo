import { useEffect, useMemo, useState } from "react";
import { runWhenIdle } from "./idle";

/**
 * Which pages of a swipeable pager should be mounted. The page in view mounts at once; its
 * neighbours mount when the UI is idle, so a swipe finds them ready without the first paint
 * paying for every tab. A page stays mounted once shown, keeping its scroll position.
 */
export function useMountedPages(index: number, count: number): boolean[] {
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => new Set([index]));
  if (!mounted.has(index)) setMounted(new Set(mounted).add(index));
  useEffect(() => {
    // Neighbours are built a moment after the page settles, not during the slide to it: a page
    // mounting mid-slide froze the swipe when tabs were changed quickly.
    return runWhenIdle(() => {
      setMounted((current) => {
        const next = new Set(current);
        for (const page of [index - 1, index, index + 1]) if (page >= 0 && page < count) next.add(page);
        return next.size === current.size ? current : next;
      });
    }, 300);
  }, [index, count]);
  // The same array until a page actually mounts: callers key effects on it, and a fresh array every render
  // re-ran those effects on every render (Discover's season load looped until React gave up).
  return useMemo(() => Array.from({ length: count }, (_, page) => page === index || mounted.has(page)), [count, index, mounted]);
}
