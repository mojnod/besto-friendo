export const MIN_LIBRARY_COLUMNS = 2;
export const MAX_LIBRARY_COLUMNS = 5;
export const DEFAULT_LIBRARY_COLUMNS = 4;

export function normalizeLibraryColumns(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(MIN_LIBRARY_COLUMNS, Math.min(MAX_LIBRARY_COLUMNS, Math.round(value)))
    : DEFAULT_LIBRARY_COLUMNS;
}
