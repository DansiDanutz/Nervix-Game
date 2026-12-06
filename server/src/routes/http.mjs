/** Low-level HTTP helpers shared by the dispatcher and route modules. */

/**
 * Sent on every API response: no MIME sniffing, no full URLs leaked in Referer, and never cached by shared proxies.
 * The one exception is a handler that returns httpResponse(..., { cacheControl }) for an answer that is the same
 * for every caller (GET /market); errors and every other answer keep `private, no-store`.
 */
export const SECURITY_HEADERS = Object.freeze({
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin",
  "cache-control": "private, no-store",
});

const HTTP_RESPONSE = Symbol("httpResponse");

/**
 * A handler result with its own status code. Handlers normally return a body
 * (sent as 200); a provider webhook must answer non-2xx on rejection, so it
 * returns httpResponse(status, body) and the dispatcher passes the status on.
 * `cacheControl` replaces the default Cache-Control for this answer only.
 */
export const httpResponse = (status, body, { cacheControl = null } = {}) => Object.freeze({ [HTTP_RESPONSE]: true, status, body, cacheControl });

/** [status, body, cacheControl] for a handler result: an httpResponse keeps its status, anything else is [200, body]. */
export const statusAndBody = (result) => (result?.[HTTP_RESPONSE] ? [result.status, result.body, result.cacheControl] : [200, result]);

export const JSON_CONTENT_TYPE = "application/json; charset=utf-8";

export const send = (res, code, body, { head = false, cacheControl = null } = {}) => {
  // The client left (an upload aborted mid-body, a reset): there is nobody to answer.
  if (res.destroyed) return;
  const cache = cacheControl ? { "cache-control": cacheControl } : {};
  res.writeHead(code, { "content-type": JSON_CONTENT_TYPE, ...SECURITY_HEADERS, ...cache });
  res.end(head ? undefined : JSON.stringify(body));
};

const KIB = 1024;

/**
 * The largest request body read, JSON or raw (T30). The dispatcher reads the
 * body before the handler runs, so before any rate limit or authorisation:
 * this is what an anonymous client can make the server hold per request,
 * in one buffer however the body is chunked (createBodyBuffer).
 *
 * Sized from the routes. The largest body any route keeps whole is a
 * knowledge source (routes/merchants.mjs: content 8000 characters, kind 20,
 * uri 400); JSON spends at most 6 bytes on a character (\uXXXX), so it is
 * under 51 KB, and 64 KiB is the next power of two. An agent message
 * (4000 + 2000 characters) is under 37 KB the same way, every other write is
 * a few kilobytes, and a NervixPay webhook delivery is 13 short fields. The
 * public demo proxy refuses 256 KiB before any of this (scripts/deploy/serve.mjs).
 */
export const MAX_BODY_BYTES = 64 * KIB;

/**
 * How much of a refused body is read off and thrown away, and for how long,
 * before the connection is destroyed (discardBody).
 *
 * After an early 413 the rest of the body is still arriving. Destroying the
 * socket at once closes it with unread bytes, which resets the connection: a
 * client still uploading sees EPIPE or ECONNRESET in place of the answer
 * (Node 26 on loopback, 1 MiB body: 9 of 10 fetches; 2 of 10 with
 * `Connection: close`; none with a drain). Leaving the stream paused stalls
 * the connection until the keep-alive timeout, and Node's own drain of an
 * unread request (`_dump`) has no byte limit. So the rest is discarded, never
 * buffered, within these two limits, and the connection stays usable when it
 * fits. The dispatcher does the same for a body it never read (a request
 * refused before its body, or a body on a method that takes none). 256 KiB is the public demo proxy's cap: whatever the proxy forwards
 * gets its 413 relayed whole, and no client of ours sends more. 5 s is enough
 * for that much at 51 KiB/s; a slower client only loses a refused request.
 */
export const DRAIN_MAX_BYTES = 256 * KIB;
export const DRAIN_TIMEOUT_MS = 5_000;

const PAYLOAD_TOO_LARGE = 413;
const BAD_REQUEST = 400;
const BYTE_COUNT = /^\d+$/;

/**
 * A body refused before any handler runs. `status` and `code` are what the
 * client gets; `message` is fixed text, never the input or a parser's words.
 */
export class BodyError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "BodyError";
    this.status = status;
    this.code = code;
  }
}

const tooLarge = (maxBytes) => new BodyError(PAYLOAD_TOO_LARGE, "payload_too_large", `request body exceeds ${maxBytes} bytes`);
const invalidJson = () => new BodyError(BAD_REQUEST, "invalid_json", "request body is not valid JSON");
const notAnObject = () => new BodyError(BAD_REQUEST, "invalid_json", "request body must be a JSON object");

/** The Content-Length a request declares, or null when it has none (a chunked body) or it is not a byte count. */
function declaredLength(req) {
  const value = req.headers?.["content-length"];
  return typeof value === "string" && BYTE_COUNT.test(value) ? Number(value) : null;
}

const INITIAL_BODY_BYTES = KIB;
const NO_BYTES = Buffer.alloc(0);

/**
 * One buffer for a whole body, however many chunks it arrives in. Each chunk
 * is copied in and let go: a body costs at most `maxBytes` (plus the buffer
 * being replaced, while it grows), not one Buffer per socket read. Kept
 * chunks made a 64 KiB body sent a byte at a time hold 13.7 MiB of heap
 * (53 MiB resident) for one connection. Nothing is reserved until the first
 * byte; the buffer then doubles from 1 KiB, never past `maxBytes`.
 */
export function createBodyBuffer(maxBytes) {
  let buffer = NO_BYTES;
  let length = 0;
  const grow = (needed) => {
    const grown = Buffer.alloc(Math.min(maxBytes, Math.max(needed, buffer.length * 2, INITIAL_BODY_BYTES)));
    buffer.copy(grown, 0, 0, length);
    buffer = grown;
  };
  return Object.freeze({
    /** Copies `chunk` in. False, with nothing copied, when it would pass `maxBytes`. */
    add(chunk) {
      const needed = length + chunk.length;
      if (needed > maxBytes) return false;
      if (needed > buffer.length) grow(needed);
      chunk.copy(buffer, length);
      length = needed;
      return true;
    },
    /** The bytes so far: a view of the one buffer, not a copy. */
    bytes: () => buffer.subarray(0, length),
    capacity: () => buffer.length,
  });
}

/**
 * The request body as one Buffer of at most `maxBytes`. A Content-Length over
 * the cap is refused before a byte is read. Otherwise the bytes are counted as
 * they arrive (a chunked body declares nothing, and the count never relies on
 * the header) and reading stops at the chunk that passes the cap: nothing is
 * kept beyond it, and what is kept sits in one buffer (createBodyBuffer). On
 * a refusal the stream is left paused, so the caller can answer and then
 * discardBody.
 */
export function readRaw(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    if ((declaredLength(req) ?? 0) > maxBytes) return reject(tooLarge(maxBytes));
    const body = createBodyBuffer(maxBytes);
    const settle = (finish, value) => {
      req.off("data", onData).off("end", onEnd).off("error", onError).off("close", onClose);
      finish(value);
    };
    function onData(chunk) {
      if (body.add(chunk)) return;
      req.pause();
      settle(reject, tooLarge(maxBytes));
    }
    const onEnd = () => settle(resolve, body.bytes());
    const onError = (error) => settle(reject, error);
    const onClose = () => settle(reject, new Error("request closed before its body ended"));
    req.on("data", onData).on("end", onEnd).on("error", onError).on("close", onClose);
  });
}

/**
 * The parsed value, or a BodyError. JSON.parse's own message quotes the input
 * ("Unexpected token 'x', "x..." is not valid JSON"), so it is dropped, not
 * forwarded: the client gets the same fixed text whatever it sent.
 */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw invalidJson();
  }
}

/**
 * `value` when it is a JSON object, else a BodyError: `null`, an array, a
 * string, a number and a boolean all parse, and none is a body a handler can
 * read fields off (`null.x` throws).
 */
export function jsonObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw notAnObject();
  return value;
}

/** The request body parsed as JSON ({} when empty), read under the same cap as readRaw. */
export async function readJson(req, maxBytes = MAX_BODY_BYTES) {
  const raw = await readRaw(req, maxBytes);
  if (raw.length === 0) return {};
  return parseJson(raw.toString("utf8"));
}

/**
 * Reads off and drops whatever body a request still carries: one refused by
 * the readers, or one nobody read (see DRAIN_MAX_BYTES). Past `maxBytes`
 * more, or `timeoutMs`, the request and its socket are destroyed. A request
 * already read to its end is left alone, and one that arrived whole is only
 * let go: nothing more is coming, so there is nothing to count or to time.
 */
export function discardBody(req, { maxBytes = DRAIN_MAX_BYTES, timeoutMs = DRAIN_TIMEOUT_MS } = {}) {
  if (req.readableEnded || req.destroyed) return;
  if (req.complete) return void req.resume();
  let discarded = 0;
  const giveUp = () => req.destroy();
  const deadline = setTimeout(giveUp, timeoutMs);
  deadline.unref();
  const done = () => clearTimeout(deadline);
  req.on("data", (chunk) => {
    discarded += chunk.length;
    if (discarded > maxBytes) giveUp();
  });
  req.once("end", done).once("close", done);
  req.resume();
}

export function cookie(req, name) {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
