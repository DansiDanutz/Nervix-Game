/**
 * Downloads a file once with byte progress. The response lands in the HTTP
 * cache (the server sends an ETag), so the scene's loader revalidates it with
 * a 304 instead of downloading it again.
 */

export type OnBytes = (loaded: number, total: number | null) => void;

/** The size the body will decode to: X-Decoded-Content-Length for a compressed body (serve.mjs), else Content-Length. */
export function expectedBytes(headers: Headers): number | null {
  const encoding = (headers.get("content-encoding") ?? "identity").trim().toLowerCase();
  const raw = encoding === "identity" ? headers.get("content-length") : headers.get("x-decoded-content-length");
  const n = Number(raw ?? NaN);
  return raw !== null && Number.isFinite(n) && n > 0 ? n : null;
}

/** Abandon a download that has sent nothing for this long; the scene's own loader then takes over. */
export const PREFETCH_STALL_MS = 20_000;

/** Calls onStall after `ms` without a poke; poke() restarts the clock, stop() ends it. */
function stallClock(ms: number, onStall: () => void) {
  let timer = setTimeout(onStall, ms);
  return {
    poke: () => {
      clearTimeout(timer);
      timer = setTimeout(onStall, ms);
    },
    stop: () => clearTimeout(timer),
  };
}

async function readAll(res: Response, onBytes: OnBytes, poke: () => void, stalled: Promise<never>): Promise<void> {
  const total = expectedBytes(res.headers);
  if (!res.body) {
    const size = (await Promise.race([res.arrayBuffer(), stalled])).byteLength;
    onBytes(size, total ?? size);
    return;
  }
  const reader = res.body.getReader();
  stalled.catch((e) => reader.cancel(e).catch(() => undefined));
  let loaded = 0;
  for (;;) {
    const { done, value } = await Promise.race([reader.read(), stalled]);
    if (done) return;
    poke();
    loaded += value.byteLength;
    onBytes(loaded, total);
  }
}

/**
 * Downloads `url` with byte progress. Rejects if nothing arrives for `stallMs`
 * (headers or body), aborting the request so a hung connection never holds
 * the arrival back forever.
 */
export async function prefetchWithProgress(
  url: string, onBytes: OnBytes, fetchImpl: typeof fetch = fetch, stallMs: number = PREFETCH_STALL_MS,
): Promise<void> {
  const abort = new AbortController();
  let onStall: (e: Error) => void = () => {};
  const stalled = new Promise<never>((_resolve, reject) => { onStall = reject; });
  stalled.catch(() => undefined);
  const clock = stallClock(stallMs, () => {
    const error = new Error(`${url} stalled: no bytes for ${stallMs} ms`);
    onStall(error);
    abort.abort(error);
  });
  try {
    const res = await Promise.race([fetchImpl(url, { signal: abort.signal }), stalled]);
    if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
    clock.poke();
    await readAll(res, onBytes, clock.poke, stalled);
  } finally {
    clock.stop();
  }
}
