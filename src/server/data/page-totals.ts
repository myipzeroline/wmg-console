import "server-only";

/**
 * A paged list's totals (the wallet ledger, ธุรกรรมทั้งหมด): its first page always counts them afresh, so what staff
 * open is exact; a later page of the same filter (`key`) reuses what was counted for up to a minute, so turning
 * pages doesn't count the whole filter again. A new filter, or a minute later, counts afresh. Plain values only
 * (sums and counts): words are put to them per request. The most recent 500 filters are kept, in this process.
 */
const KEEP_MS = 60_000;
const MAX_KEPT = 500;
const kept = new Map<string, { at: number; value: unknown }>();

export async function pageTotals<T>(key: string, page: number, load: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = kept.get(key);
  if (page > 1 && hit && now - hit.at < KEEP_MS) return hit.value as T;
  const value = await load();
  // Insertion order is age order: the first key is the oldest.
  kept.delete(key);
  kept.set(key, { at: now, value });
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
  return value;
}
