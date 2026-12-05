import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Cache, DefaultLoadingManager, FileLoader } from "three";
import { prefetchWithProgress } from "./prefetch.ts";
import {
  clearPrefetchedBuffer,
  getPrefetchedBuffer,
  storePrefetchedBuffer,
  withSeededThreeCache,
} from "./prefetchedCache.ts";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("prefetchWithProgress returns an ArrayBuffer with the exact streamed bytes", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.enqueue(new Uint8Array([4, 5, 6, 7]));
      controller.close();
    },
  });
  const res = new Response(stream, { headers: { "content-length": "7" } });
  const buf = await prefetchWithProgress("/slice/test.glb", () => {}, (async () => res) as unknown as typeof fetch);
  assert.deepEqual([...new Uint8Array(buf)], [1, 2, 3, 4, 5, 6, 7]);
});

test("withSeededThreeCache serves THREE.FileLoader from memory with zero second fetch and cleans Cache afterward", async () => {
  const url = "/slice/nervix_arrival_square.glb";
  const payload = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]).buffer;
  storePrefetchedBuffer(url, payload);
  assert.equal(getPrefetchedBuffer(url), payload);

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("FileLoader must not issue a second network fetch when seeded");
  }) as unknown as typeof fetch;

  try {
    Cache.enabled = false;
    const loaded = await new Promise<ArrayBuffer>((resolve, reject) => {
      withSeededThreeCache(
        url,
        getPrefetchedBuffer(url),
        () => {
          const loader = new FileLoader(DefaultLoadingManager);
          loader.setResponseType("arraybuffer");
          loader.load(url, (data) => resolve(data as ArrayBuffer), undefined, reject);
        },
        Cache,
        (u) => DefaultLoadingManager.resolveURL(u),
      );
    });

    assert.equal(fetchCalls, 0, "zero duplicate network fetches");
    assert.deepEqual([...new Uint8Array(loaded)], [0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    assert.equal(Cache.enabled, false, "THREE.Cache.enabled restored");
    assert.equal(Cache.files[`file:${url}`], undefined, "THREE.Cache entry cleared immediately");
  } finally {
    globalThis.fetch = originalFetch;
    clearPrefetchedBuffer(url);
  }
});

test("withSeededThreeCache cleans up THREE.Cache even when useGLTF throws a Suspense promise", () => {
  const url = "/slice/nervix_arrival_square.glb";
  const payload = new Uint8Array([9, 8, 7]).buffer;
  Cache.enabled = false;

  assert.throws(() => {
    withSeededThreeCache(
      url,
      payload,
      () => {
        assert.equal(Cache.enabled, true);
        assert.equal(Cache.get(`file:${url}`), payload);
        throw Promise.resolve();
      },
      Cache,
    );
  });

  assert.equal(Cache.enabled, false);
  assert.equal(Cache.files[`file:${url}`], undefined);
});

test("zero GLB preload while signed out and both ArrivalPreload & ArrivalSquare consume prefetched bytes", () => {
  const app = read("App.tsx");
  const openPoker = read("scene/OpenPokerScene.tsx");
  const preload = read("loading/ArrivalPreload.tsx");
  const square = read("scene/ArrivalSquare.tsx");

  // App gates arrival load, 3D chunk, loading manager and ArrivalPreload behind `entered`.
  assert.match(app, /useEffect\(\(\) => \{\s*if \(!entered\) return;[\s\S]*?watchLoadingManager[\s\S]*?loadSceneView\(\);[\s\S]*?startArrivalLoad\(/);
  assert.match(app, /\{entered && layout\?\.plaza && arrivalLoad\.phase === "preparing"[\s\S]*?<ArrivalPreload/);

  // No unconditional module-level GLB preloads in OpenPokerScene.
  assert.doesNotMatch(openPoker, /useGLTF\.preload\(/);

  // Both ArrivalPreload and ArrivalSquare read through usePrefetchedGLTF so neither races into a second fetch.
  assert.match(preload, /usePrefetchedGLTF\(url\)/);
  assert.match(square, /usePrefetchedGLTF\(arrivalUrl\(base, plaza\)\)/);
});
