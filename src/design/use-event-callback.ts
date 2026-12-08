import { useCallback, useLayoutEffect, useRef } from "react";

/** A stable JS event target for native gestures, with the latest committed closure. */
export function useEventCallback<Args extends unknown[], Result>(callback: (...args: Args) => Result) {
  const latest = useRef(callback);
  useLayoutEffect(() => { latest.current = callback; }, [callback]);
  return useCallback((...args: Args) => latest.current(...args), []);
}
