import test from "node:test";
import assert from "node:assert/strict";
import { expectedBytes, prefetchWithProgress } from "./prefetch.ts";

const chunks = (...sizes: number[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const n of sizes) controller.enqueue(new Uint8Array(n));
      controller.close();
    },
  });

const fakeFetch = (res: Response) => (async () => res) as unknown as typeof fetch;

test("the expected size is the decoded length when the body is encoded, else content-length", () => {
  assert.equal(expectedBytes(new Headers({ "content-length": "100" })), 100);
  assert.equal(expectedBytes(new Headers({ "content-length": "40", "content-encoding": "br", "x-decoded-content-length": "100" })), 100);
  assert.equal(expectedBytes(new Headers({ "content-length": "40", "content-encoding": "gzip" })), null);
  assert.equal(expectedBytes(new Headers({ "content-length": "40", "content-encoding": "identity" })), 40);
  assert.equal(expectedBytes(new Headers({ "content-length": "nope" })), null);
  assert.equal(expectedBytes(new Headers()), null);
});

test("every chunk reports the bytes so far against the expected total", async () => {
  const seen: [number, number | null][] = [];
  const res = new Response(chunks(3, 4, 5), { headers: { "content-length": "12" } });
  await prefetchWithProgress("/slice/a.glb", (loaded, total) => seen.push([loaded, total]), fakeFetch(res));
  assert.deepEqual(seen, [[3, 12], [7, 12], [12, 12]]);
});

test("an HTTP error rejects with the status", async () => {
  const res = new Response("missing", { status: 404 });
  await assert.rejects(prefetchWithProgress("/slice/a.glb", () => {}, fakeFetch(res)), /404/);
});

test("a network failure rejects", async () => {
  const broken = (async () => {
    throw new TypeError("offline");
  }) as unknown as typeof fetch;
  await assert.rejects(prefetchWithProgress("/slice/a.glb", () => {}, broken), /offline/);
});

test("a download that stops sending bytes is abandoned after the stall deadline", async () => {
  let cancelled = false;
  const stalled = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(4));
    },
    cancel() {
      cancelled = true;
    },
  });
  const seen: number[] = [];
  const res = new Response(stalled, { headers: { "content-length": "100" } });
  await assert.rejects(prefetchWithProgress("/slice/a.glb", (loaded) => seen.push(loaded), fakeFetch(res), 30), /stalled/);
  assert.deepEqual(seen, [4]);
  assert.ok(cancelled);
});

test("a server that never answers is abandoned after the stall deadline", async () => {
  const silent = ((_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as unknown as typeof fetch;
  await assert.rejects(prefetchWithProgress("/slice/a.glb", () => {}, silent, 30), /stalled/);
});
