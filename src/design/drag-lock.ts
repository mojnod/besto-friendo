import { Gesture, type GestureType } from "react-native-gesture-handler";
import { makeMutable } from "react-native-reanimated";

/**
 * One drag at a time. A touch that starts on a sideways scroller (a tab bar, a row of posters, a
 * carousel) belongs to that scroller until the finger lifts, even when the finger drifts off it, so
 * the page or tab swipe behind it must not pick the same touch up. Scrollers spread
 * `dragLockHandlers`; page swipes call `pagerBlocked()` while they are deciding whether to start.
 */
const HOLD_MS = 6000;
const lock = makeMutable(0);

/** Props for a horizontal ScrollView or FlatList. The lock also lapses on its own, in case a lift is never reported. */
export const dragLockHandlers = {
  onTouchStart: () => { lock.value = Date.now(); },
  onTouchEnd: () => { lock.value = 0; },
  onTouchCancel: () => { lock.value = 0; },
  onScrollEndDrag: () => { lock.value = 0; },
};

/**
 * The gesture to wrap a sideways scroller in when the page around it swipes between tabs (`GestureDetector`): the
 * page swipe waits for the scroller, and the scroller keeps the touch once it has it, wherever the finger goes.
 *
 * The second half matters. A native-view handler cancels its scroll view the moment the finger leaves the view's
 * bounds, and sends it an ACTION_CANCEL while it is dragging. For a tab bar a few dozen points tall that meant the
 * drag only worked while the finger stayed on the bar, and any drift up or down stopped it. With the cancel turned
 * off, the scroll view follows the finger the way an unwrapped one does.
 */
export function sidewaysScrollerGesture(pageSwipe: GestureType) {
  return Gesture.Native().blocksExternalGesture(pageSwipe).shouldCancelWhenOutside(false);
}

/** Whether a scroller owns the current touch. Safe to call from a gesture worklet. */
export function pagerBlocked(): boolean {
  "worklet";
  const since = lock.value;
  return since !== 0 && Date.now() - since < HOLD_MS;
}
