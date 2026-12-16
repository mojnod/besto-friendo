import { useCallback, useEffect, useRef } from "react";

/** Gaps between steps while a stepper is held: slow for the first few, then faster, so a long series is quick. */
export const HOLD_REPEAT_MS = [140, 70, 35] as const;
const gapAfter = (steps: number) => steps < 6 ? HOLD_REPEAT_MS[0] : steps < 20 ? HOLD_REPEAT_MS[1] : HOLD_REPEAT_MS[2];

/**
 * Press-and-hold repeat for a + / − stepper. Spread the result onto a Pressable: a tap still steps once through its
 * onPress, and holding steps again and again, faster the longer it is held, until it is let go or `step` returns
 * false (the end of the range).
 */
export function useHoldRepeat(step: () => boolean) {
  const latest = useRef(step);
  useEffect(() => { latest.current = step; });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = null; }, []);
  const start = useCallback(() => {
    stop();
    let steps = 0;
    const tick = () => {
      timer.current = null;
      if (!latest.current()) return;
      steps += 1;
      timer.current = setTimeout(tick, gapAfter(steps));
    };
    tick();
  }, [stop]);
  useEffect(() => stop, [stop]);
  return { onLongPress: start, onPressOut: stop, delayLongPress: 300 };
}
