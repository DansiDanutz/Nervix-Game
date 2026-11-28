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

export async function prefetchWithProgress(url: string, onBytes: OnBytes, fetchImpl: typeof fetch = fetch): Promise<void> {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  const total = expectedBytes(res.headers);
  if (!res.body) {
    const size = (await res.arrayBuffer()).byteLength;
    onBytes(size, total ?? size);
    return;
  }
  const reader = res.body.getReader();
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    loaded += value.byteLength;
    onBytes(loaded, total);
  }
}
