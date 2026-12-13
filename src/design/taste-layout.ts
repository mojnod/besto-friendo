/** Leave room for the radar labels and a second panel. Large text keeps the stacked layout. */
export function tasteLayout(width: number, fontScale: number) {
  const split = width >= 720 && fontScale <= 1.35;
  const contentWidth = Math.min(width, split ? 1040 : 620);
  const gap = split ? 28 : 22;
  // Both screens use 20dp of padding on each side.
  const panelWidth = split ? (contentWidth - 40 - gap) / 2 : contentWidth - 40;
  return { split, contentWidth, gap, panelWidth };
}
