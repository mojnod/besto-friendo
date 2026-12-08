/**
 * How a filter dropdown opens. A short list of choices opens as a menu right under its button, where
 * the thumb already is. A long one (genres, themes, seasons) is easier to scan and scroll in a bottom
 * sheet, so it opens there instead.
 */
export const POPOVER_MAX_OPTIONS = 7;

export function opensAsPopover(optionCount: number): boolean {
  return optionCount > 0 && optionCount <= POPOVER_MAX_OPTIONS;
}
