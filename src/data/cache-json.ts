/** Serialize large row caches in bounded slices so persistence yields to input and navigation. */
export const CACHE_JSON_BATCH_ROWS = 64;
export async function encodeCacheRows(rows: readonly unknown[], version: number, current: () => boolean = () => true, meta?: Record<string, number>): Promise<string | null> {
  const chunks: string[] = [];
  for (let start = 0; start < rows.length; start += CACHE_JSON_BATCH_ROWS) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (!current()) return null;
    const batch: string[] = [];
    for (let index = start; index < Math.min(rows.length, start + CACHE_JSON_BATCH_ROWS); index++) batch.push(JSON.stringify(rows[index]) ?? "null");
    chunks.push(batch.join(","));
  }
  if (!current()) return null;
  const metadata = meta ? `,"meta":${JSON.stringify(meta)}` : "";
  return `{"v":${version},"count":${rows.length}${metadata},"rows":[${chunks.join(",")}]}`;
}
