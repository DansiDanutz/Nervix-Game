/**
 * A bounded cache whose entries are reference counted: holders acquire an entry while they use it
 * and release it when done. When the cache is over its limit, only entries nobody holds are
 * evicted (oldest first) and disposed, so a value still on screen is never disposed under its
 * holder. If every entry is held the cache grows past its limit and shrinks back as holders release.
 * No runtime imports: unit-tested with Node type stripping (refCountedCache.test.ts).
 */
export interface RefCountedCache<T> {
  /**
   * The value for `key` (created on a miss) with its count raised; null when the factory yields null.
   * `make` overrides the cache's `create` for this miss, for values built from data the key does not carry.
   */
  acquire(key: string, make?: () => T | null): T | null;
  /** Lowers the count for `key`; an unheld entry becomes evictable. Unknown or unheld keys are ignored. */
  release(key: string): void;
  /** Current holders of `key` (0 when absent). */
  refs(key: string): number;
  /** Whether `key` is cached. */
  has(key: string): boolean;
  readonly size: number;
}

interface Entry<T> {
  readonly value: T;
  readonly count: number;
}

export function refCountedCache<T>(limit: number, create: (key: string) => T | null, dispose: (value: T) => void): RefCountedCache<T> {
  if (!(limit > 0)) throw new Error(`refCountedCache: limit must be positive, got ${limit}`);
  const entries = new Map<string, Entry<T>>();

  /** Disposes the oldest unheld entries until the cache is within `room` of its limit. */
  const evictUnheld = (room: number) => {
    for (const [key, entry] of entries) {
      if (entries.size + room <= limit) return;
      if (entry.count > 0) continue;
      entries.delete(key);
      dispose(entry.value);
    }
  };

  return {
    acquire(key, make) {
      const hit = entries.get(key);
      if (hit) {
        entries.set(key, { value: hit.value, count: hit.count + 1 });
        return hit.value;
      }
      const value = make ? make() : create(key);
      if (value === null) return null;
      evictUnheld(1);
      entries.set(key, { value, count: 1 });
      return value;
    },
    release(key) {
      const hit = entries.get(key);
      if (!hit || hit.count === 0) return;
      entries.set(key, { value: hit.value, count: hit.count - 1 });
      if (hit.count === 1) evictUnheld(0);
    },
    refs: (key) => entries.get(key)?.count ?? 0,
    has: (key) => entries.has(key),
    get size() {
      return entries.size;
    },
  };
}
