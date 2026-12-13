// Two phone-sized columns on unfolded displays, capped for tablet readability.
export function feedLayout(width: number, selected: boolean) {
  const wide = width >= 720;
  const split = wide && selected;
  const column = Math.min(split ? width / 2 : width, 620);
  const gutter = (width - column * (split ? 2 : 1)) / 2;
  return { wide, split, column, gutter };
}
