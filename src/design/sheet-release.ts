/**
 * What a bottom sheet does when a downward drag on it ends: go away, or settle back. It goes when it
 * has been pulled far enough or flicked fast enough, the same two tests every phone's sheets use.
 */
export const SHEET_DISMISS_DISTANCE = 96;
export const SHEET_DISMISS_VELOCITY = 0.9;
/** A slow flick still needs a little travel, or a tap that slips would close the sheet. */
const MIN_FLICK_DISTANCE = 24;

export function sheetReleaseAction(dy: number, vy: number): "dismiss" | "restore" {
  "worklet";
  if (!Number.isFinite(dy) || !Number.isFinite(vy)) return "restore";
  if (dy >= SHEET_DISMISS_DISTANCE) return "dismiss";
  if (vy >= SHEET_DISMISS_VELOCITY && dy >= MIN_FLICK_DISTANCE) return "dismiss";
  return "restore";
}

/** How far the sheet sits below its resting place for a drag of `dy`. It never rises above it. */
export function sheetDragOffset(dy: number): number {
  "worklet";
  return Number.isFinite(dy) && dy > 0 ? dy : 0;
}

/** Whether a move is a downward drag (and so the sheet's), not a tap, a sideways swipe or a scroll up. */
export function isSheetDrag(dx: number, dy: number): boolean {
  "worklet";
  return dy > 6 && Math.abs(dy) > Math.abs(dx);
}
