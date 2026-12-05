/**
 * Downloads a file once with byte progress and returns its ArrayBuffer so the
 * scene's GLTFLoader parses the in-memory bytes instead of fetching a second time.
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

async function readAll(res: Response, onBytes: OnBytes, poke: () => void, stalled: Promise<never>): Promise<ArrayBuffer> {
  const total = expectedBytes(res.headers);
  if (!res.body) {
    const buffer = await Promise.race([res.arrayBuffer(), stalled]);
    onBytes(buffer.byteLength, total ?? buffer.byteLength);
    return buffer;
  }
  const reader = res.body.getReader();
  stalled.catch((e) => reader.cancel(e).catch(() => undefined));
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await Promise.race([reader.read(), stalled]);
    if (done) break;
    poke();
    chunks.push(value);
    loaded += value.byteLength;
    onBytes(loaded, total);
  }
  const combined = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined.buffer;
}

/**
 * Downloads `url` with byte progress and resolves to its ArrayBuffer. Rejects
 * if nothing arrives for `stallMs` (headers or body), aborting the request so a
 * hung connection never holds the arrival back forever.
 */
export async function prefetchWithProgress(
  url: string, onBytes: OnBytes, fetchImpl: typeof fetch = fetch, stallMs: number = PREFETCH_STALL_MS,
): Promise<ArrayBuffer> {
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
    return await readAll(res, onBytes, clock.poke, stalled);
  } finally {
    clock.stop();
  }
}
