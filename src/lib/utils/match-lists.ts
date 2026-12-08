/** A list from the config matched against the same list in Saleor. */
interface MatchedLists<D, C> {
  /** Each config member in config order, with the Saleor member of the same key if there is one. */
  readonly desired: ReadonlyArray<{ readonly desired: D; readonly current: C | undefined }>;
  /** Saleor members whose key the config doesn't list. */
  readonly removed: readonly C[];
}

/**
 * Matches the config's list against Saleor's by key. A list the config leaves out (`undefined`)
 * is unmanaged: nothing is added or removed. When Saleor has several members with one key, the
 * last one is matched, and all of them count as removed if the config doesn't list the key.
 * Diff and deploy both match lists through this, so they agree on what changed.
 */
export function matchLists<T>(
  desired: readonly T[] | undefined,
  current: readonly T[],
  key: (item: T) => string,
): MatchedLists<T, T>;
export function matchLists<D, C>(
  desired: readonly D[] | undefined,
  current: readonly C[],
  desiredKey: (item: D) => string,
  currentKey: (item: C) => string,
): MatchedLists<D, C>;
export function matchLists<D, C>(
  desired: readonly D[] | undefined,
  current: readonly C[],
  desiredKey: (item: D) => string,
  currentKey: (item: C) => string = desiredKey as unknown as (item: C) => string,
): MatchedLists<D, C> {
  if (desired === undefined) return { desired: [], removed: [] };

  const currentByKey = new Map(current.map((item) => [currentKey(item), item]));
  const desiredKeys = new Set(desired.map(desiredKey));
  const matched = desired.map((item) => ({
    desired: item,
    current: currentByKey.get(desiredKey(item)),
  }));
  const removed = current.filter((item) => !desiredKeys.has(currentKey(item)));

  return { desired: matched, removed };
}
