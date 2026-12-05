/**
 * In-memory handoff from prefetchWithProgress() to THREE.FileLoader (inside
 * GLTFLoader / drei useGLTF), preventing a duplicate 20 MB network fetch of
 * the arrival GLB. Pure TypeScript with zero three/react imports so the shell
 * bundle stays light and Node unit tests exercise it directly.
 */

export interface ThreeFileCacheLike {
  enabled: boolean;
  add: (key: string, file: unknown) => void;
  remove: (key: string) => void;
}

const buffers = new Map<string, ArrayBuffer>();

export function storePrefetchedBuffer(url: string, buffer: ArrayBuffer): void {
  buffers.set(url, buffer);
}

export function getPrefetchedBuffer(url: string): ArrayBuffer | undefined {
  return buffers.get(url);
}

export function clearPrefetchedBuffer(url: string): void {
  buffers.delete(url);
}

/**
 * Temporarily seeds `cache` under THREE.FileLoader's `file:<resolvedUrl>` key
 * for the synchronous duration of `run()`, then immediately removes the entry
 * and restores `cache.enabled`. Even when `run()` throws a React Suspense
 * promise, the `finally` block cleans up after FileLoader has already captured
 * the cached ArrayBuffer.
 */
export function withSeededThreeCache<T>(
  url: string,
  buffer: ArrayBuffer | undefined,
  run: () => T,
  cache: ThreeFileCacheLike,
  resolveUrl: (u: string) => string = (u) => u,
): T {
  if (!buffer) return run();
  const key = `file:${resolveUrl(url)}`;
  const wasEnabled = cache.enabled;
  cache.enabled = true;
  cache.add(key, buffer);
  try {
    return run();
  } finally {
    cache.remove(key);
    cache.enabled = wasEnabled;
  }
}
