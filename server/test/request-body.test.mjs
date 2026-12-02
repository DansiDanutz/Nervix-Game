/**
 * T30: the body readers (routes/http.mjs) stop at MAX_BODY_BYTES. They are
 * called before any handler, so before any rate limit or authorisation: the
 * cap is what an anonymous client can make the server hold. Fake request
 * streams count the chunks the reader made them produce, so "stopped early"
 * is observed, not assumed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Readable } from "node:stream";

import { BodyError, DRAIN_MAX_BYTES, DRAIN_TIMEOUT_MS, MAX_BODY_BYTES, createBodyBuffer, discardBody, readJson, readRaw } from "../src/routes/http.mjs";

const KIB = 1024;
const TOO_LARGE = Object.freeze({ status: 413, code: "payload_too_large", message: `request body exceeds ${MAX_BODY_BYTES} bytes` });

/**
 * A request-like stream over `chunks`. It produces one chunk each time the
 * consumer has taken the last (highWaterMark 1), so `pulled()` is the number
 * of chunks the reader consumed, give or take the one in flight.
 */
function fakeRequest(chunks, headers = {}) {
  const buffers = chunks.map((chunk) => Buffer.from(chunk));
  let next = 0;
  const req = new Readable({
    highWaterMark: 1,
    read() {
      const chunk = next < buffers.length ? buffers[next] : null;
      next += 1;
      this.push(chunk);
    },
  });
  return Object.assign(req, { headers, pulled: () => Math.min(next, buffers.length) });
}

/** `bytes` of valid JSON, exactly. */
const jsonOfBytes = (bytes) => `{"p":"${"x".repeat(bytes - 8)}"}`;
const kibChunks = (count) => Array.from({ length: count }, () => "x".repeat(KIB));
const refused = (expected) => (error) => {
  assert.ok(error instanceof BodyError, `a BodyError, got ${error?.name}: ${error?.message}`);
  assert.deepEqual({ status: error.status, code: error.code, message: error.message }, expected);
  return true;
};

test("the default cap is 64 KiB, and the drain allowance is bounded in bytes and time", () => {
  assert.equal(MAX_BODY_BYTES, 64 * KIB);
  assert.equal(DRAIN_MAX_BYTES, 256 * KIB);
  assert.ok(DRAIN_TIMEOUT_MS > 0 && DRAIN_TIMEOUT_MS <= 10_000);
});

test("a body under the cap is read whole, as bytes and as JSON", async () => {
  assert.deepEqual(await readRaw(fakeRequest(["sig", "ned"])), Buffer.from("signed"));
  assert.deepEqual(await readJson(fakeRequest(['{"a":', "1}"], { "content-length": "7" })), { a: 1 });
});

test("a body exactly at the cap is accepted", async () => {
  const body = jsonOfBytes(MAX_BODY_BYTES);
  assert.equal(Buffer.byteLength(body), MAX_BODY_BYTES);
  assert.equal((await readRaw(fakeRequest([body]))).length, MAX_BODY_BYTES);
  assert.equal((await readJson(fakeRequest([body], { "content-length": String(MAX_BODY_BYTES) }))).p.length, MAX_BODY_BYTES - 8);
});

test("one byte over the cap is refused, by both readers", async () => {
  const body = jsonOfBytes(MAX_BODY_BYTES + 1);
  await assert.rejects(readRaw(fakeRequest([body])), refused(TOO_LARGE));
  await assert.rejects(readJson(fakeRequest([body])), refused(TOO_LARGE));
});

test("a body with no Content-Length that grows past the cap is refused at the chunk that passes it, and reading stops", async () => {
  const total = 1024;
  const req = fakeRequest(kibChunks(total));
  await assert.rejects(readRaw(req), refused(TOO_LARGE));
  const atCap = MAX_BODY_BYTES / KIB;
  assert.ok(req.pulled() > atCap && req.pulled() <= atCap + 2, `consumed ${req.pulled()} of ${total} chunks`);
  assert.equal(req.isPaused(), true, "left paused: nothing more is read until the caller decides");
  assert.equal(req.destroyed, false, "not destroyed: the caller can still answer on this connection");
  assert.equal(req.listenerCount("data"), 0);
});

test("a Content-Length smaller than the body is not believed: the bytes are counted", async () => {
  const req = fakeRequest(kibChunks(200), { "content-length": "10" });
  await assert.rejects(readJson(req), refused(TOO_LARGE));
  assert.ok(req.pulled() <= MAX_BODY_BYTES / KIB + 2);
});

test("a Content-Length over the cap is refused without reading a byte", async () => {
  for (const read of [readRaw, readJson]) {
    const req = fakeRequest(kibChunks(200), { "content-length": String(MAX_BODY_BYTES + 1) });
    await assert.rejects(read(req), refused(TOO_LARGE));
    assert.equal(req.pulled(), 0);
    assert.equal(req.listenerCount("data"), 0);
  }
  await assert.rejects(readRaw(fakeRequest([], { "content-length": "99999999999999999999999" })), refused(TOO_LARGE));
});

test("a Content-Length that is not a byte count is ignored and the body is still counted", async () => {
  for (const value of ["abc", "-5", "1e9", "", " 12", "0x10"]) {
    assert.deepEqual(await readJson(fakeRequest(['{"ok":true}'], { "content-length": value })), { ok: true }, value);
  }
  await assert.rejects(readRaw(fakeRequest(kibChunks(200), { "content-length": "abc" })), refused(TOO_LARGE));
});

test("an empty body is an empty object for JSON and no bytes for raw", async () => {
  assert.deepEqual(await readJson(fakeRequest([])), {});
  assert.deepEqual(await readJson(fakeRequest([], { "content-length": "0" })), {});
  assert.equal((await readRaw(fakeRequest([]))).length, 0);
});

test("a multi-byte character split across chunks is decoded once the body is whole", async () => {
  const bytes = Buffer.from(JSON.stringify({ name: "café € \u{1f600}" }));
  const split = [bytes.subarray(0, 14), bytes.subarray(14, 17), bytes.subarray(17, 22), bytes.subarray(22)];
  assert.deepEqual(await readJson(fakeRequest(split)), { name: "café € \u{1f600}" });
});

test("a caller may pass its own cap", async () => {
  const tooLargeFor = (maxBytes) => ({ ...TOO_LARGE, message: `request body exceeds ${maxBytes} bytes` });
  assert.equal((await readRaw(fakeRequest(["12345678"]), 8)).length, 8);
  await assert.rejects(readRaw(fakeRequest(["123456789"]), 8), refused(tooLargeFor(8)));
  await assert.rejects(readJson(fakeRequest(['{"a":"bcdef"}']), 8), refused(tooLargeFor(8)));
  assert.equal((await readRaw(fakeRequest(kibChunks(100)), 128 * KIB)).length, 100 * KIB);
});

test("a stream error or a close before the end rejects instead of hanging, and leaves no listeners", async () => {
  const failing = fakeRequest(kibChunks(4));
  const read = readRaw(failing);
  failing.destroy(new Error("socket hang up"));
  await assert.rejects(read, /socket hang up/);
  const closing = fakeRequest(kibChunks(4));
  const closed = readJson(closing);
  closing.destroy();
  await assert.rejects(closed, (error) => !(error instanceof BodyError));
  for (const req of [failing, closing]) assert.deepEqual(["data", "end", "error", "close"].map((e) => req.listenerCount(e)), [0, 0, 0, 0]);
});

test("after a whole body the reader leaves no listeners behind", async () => {
  const req = fakeRequest(["{}"]);
  await readJson(req);
  assert.deepEqual(["data", "end", "error", "close"].map((e) => req.listenerCount(e)), [0, 0, 0, 0]);
});

/** The byte at position `i` of a body whose every position is recognisable. */
const byteAt = (i) => (i * 31 + 7) % 251;
const patterned = (bytes) => Buffer.from(Array.from({ length: bytes }, (_, i) => byteAt(i)));

/**
 * Drips `bytes` into a pending `read`, one at a time, every chunk being the
 * SAME one-byte Buffer with a new value in it, handed straight to the reader
 * (a flowing stream with nothing buffered emits what is pushed at once). A
 * reader that keeps its chunks (one Buffer per socket read, a few hundred
 * bytes each) ends up with `bytes` references to that one Buffer, all showing
 * the last value; only a reader that copies each byte out as it arrives
 * returns the body that was sent.
 */
async function drip(read, bytes, headers = {}) {
  const req = Object.assign(new Readable({ read() {} }), { headers });
  const reading = read(req);
  reading.catch(() => {});
  await new Promise((r) => setImmediate(r));
  const scratch = Buffer.alloc(1);
  for (let i = 0; i < bytes; i++) {
    scratch[0] = byteAt(i);
    req.push(scratch);
  }
  req.push(null);
  return reading;
}

test("a body dripped a byte at a time is copied into one buffer no larger than the cap: no chunk is kept", async () => {
  const dripped = await drip(readRaw, MAX_BODY_BYTES, { "content-length": String(MAX_BODY_BYTES) });
  assert.equal(dripped.length, MAX_BODY_BYTES);
  assert.ok(dripped.equals(patterned(MAX_BODY_BYTES)), "byte for byte what was sent");
  assert.ok(dripped.buffer.byteLength <= MAX_BODY_BYTES, `the body sits in one ${dripped.buffer.byteLength}-byte buffer`);
  const short = await drip(readRaw, 3000);
  assert.ok(short.equals(patterned(3000)));
  assert.ok(short.buffer.byteLength <= 4 * KIB, `a small body does not reserve the cap (${short.buffer.byteLength} bytes)`);
  const text = JSON.stringify({ name: "caf\u00e9 \u6f22" });
  assert.deepEqual(await readJson(fakeRequest([...Buffer.from(text)].map((byte) => [byte]))), { name: "caf\u00e9 \u6f22" });
  await assert.rejects(drip(readRaw, MAX_BODY_BYTES + 1), refused(TOO_LARGE));
});

test("the one buffer grows geometrically up to the cap, and never past it, however the body is chunked", () => {
  const body = createBodyBuffer(MAX_BODY_BYTES);
  assert.equal(body.capacity(), 0, "nothing is reserved before the first byte");
  const capacities = new Set();
  const one = Buffer.alloc(1);
  for (let i = 0; i < MAX_BODY_BYTES; i++) {
    one[0] = byteAt(i);
    assert.equal(body.add(one), true);
    capacities.add(body.capacity());
  }
  assert.ok(Math.max(...capacities) <= MAX_BODY_BYTES);
  assert.ok(capacities.size <= 8, `${MAX_BODY_BYTES} one-byte chunks cost ${capacities.size} allocations: ${[...capacities].join(", ")}`);
  assert.ok(body.bytes().equals(patterned(MAX_BODY_BYTES)));
  assert.equal(body.bytes().buffer.byteLength, body.capacity(), "the bytes are a view of that one buffer");
  assert.equal(body.add(one), false, "one byte past the cap is not taken");
  assert.equal(body.bytes().length, MAX_BODY_BYTES);
  assert.equal(body.capacity(), MAX_BODY_BYTES);
});

test("the buffer takes chunks of any size up to the cap exactly, and a refused chunk leaves it as it was", () => {
  const whole = createBodyBuffer(MAX_BODY_BYTES);
  assert.equal(whole.add(patterned(MAX_BODY_BYTES)), true);
  assert.equal(whole.capacity(), MAX_BODY_BYTES);
  const mixed = createBodyBuffer(10);
  assert.equal(mixed.add(Buffer.from("abcd")), true);
  assert.equal(mixed.add(Buffer.from("efghijk")), false, "4 + 7 passes 10");
  assert.equal(mixed.bytes().toString(), "abcd");
  assert.equal(mixed.add(Buffer.from("efghij")), true);
  assert.equal(mixed.bytes().toString(), "abcdefghij");
  assert.ok(mixed.capacity() <= 10);
  assert.equal(createBodyBuffer(8).bytes().length, 0);
});

/** A refused request: the reader stopped at a 4 KiB cap, the rest is unread. */
async function refusedRequest(chunks) {
  const req = fakeRequest(chunks);
  await assert.rejects(readRaw(req, 4 * KIB));
  return req;
}

test("discardBody reads off what is left of a refused body without keeping it, when it fits the allowance", async () => {
  const total = 40;
  const req = await refusedRequest(kibChunks(total));
  discardBody(req, { maxBytes: 64 * KIB, timeoutMs: 1000 });
  await once(req, "end");
  assert.equal(req.pulled(), total);
  assert.equal(req.readableLength, 0, "nothing buffered");
});

test("discardBody destroys the request once the rest passes the byte allowance", async () => {
  const total = 1024;
  const req = await refusedRequest(kibChunks(total));
  discardBody(req, { maxBytes: 8 * KIB, timeoutMs: 1000 });
  await once(req, "close");
  assert.equal(req.readableEnded, false, "cut off, not read to the end");
  assert.ok(req.pulled() <= 5 + 8 + 3, `read ${req.pulled()} of ${total} chunks`);
});

test("discardBody destroys a request whose body stalls past the deadline", async () => {
  const stalled = Object.assign(new Readable({ read() {} }), { headers: {} });
  const started = Date.now();
  discardBody(stalled, { maxBytes: 64 * KIB, timeoutMs: 30 });
  await once(stalled, "close");
  assert.equal(stalled.readableEnded, false);
  assert.ok(Date.now() - started < 1000);
});

test("discardBody's deadline is cleared once the rest has arrived: it never fires on a connection that is in use again", async () => {
  const timeoutMs = 30;
  // Like a node:http request, not destroyed by reaching its end: only the deadline could destroy it.
  const chunks = kibChunks(40).map((chunk) => Buffer.from(chunk));
  const req = Object.assign(new Readable({ autoDestroy: false, highWaterMark: 1, read() { this.push(chunks.shift() ?? null); } }), { headers: {} });
  await assert.rejects(readRaw(req, 4 * KIB));
  discardBody(req, { maxBytes: 64 * KIB, timeoutMs });
  await once(req, "end");
  await new Promise((r) => setTimeout(r, timeoutMs * 4));
  assert.equal(req.destroyed, false, "the deadline did not fire after the body ended");
});

test("discardBody lets go of a request that already arrived whole without counting or timing it", async () => {
  const total = 40;
  const arrived = Object.assign(fakeRequest(kibChunks(total)), { complete: true });
  const outcome = Promise.race([once(arrived, "end").then(() => "ended"), once(arrived, "close").then(() => "destroyed")]);
  discardBody(arrived, { maxBytes: 1, timeoutMs: 1 });
  assert.equal(await outcome, "ended", "what Node had already taken in is dropped, not treated as an overrun");
  assert.equal(arrived.pulled(), total);
});

test("discardBody does nothing to a request that was read to the end", async () => {
  const req = fakeRequest(["{}"]);
  await readJson(req);
  discardBody(req, { maxBytes: 1, timeoutMs: 1 });
  assert.equal(req.listenerCount("data"), 0);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(req.readableEnded, true);
});
