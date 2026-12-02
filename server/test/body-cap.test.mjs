/**
 * T30 through the real dispatcher on a real socket: a body over the cap is
 * answered 413 with the usual envelope and headers before the handler (or a
 * webhook's signature check) runs, the unread rest is discarded within the
 * drain allowance, and the server keeps answering. Also behind the public
 * demo proxy (scripts/deploy/serve.mjs), which has its own, larger cap.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import net from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { DRAIN_MAX_BYTES, MAX_BODY_BYTES } from "../src/routes/http.mjs";
import { rawBodyRoute } from "../src/routes/write-guard.mjs";
import { signEvent } from "../src/payments-webhook.mjs";
import { SIGNATURE_HEADER, verifySignature } from "../src/nervixpay-signature.mjs";
import { createServeServer, MAX_BODY_BYTES as PROXY_MAX_BODY_BYTES } from "../../scripts/deploy/serve.mjs";

const KIB = 1024;
const MIB = 1024 * KIB;
/** One socket read may land after the limit was passed, and the request head is counted too. */
const READ_SLACK_BYTES = 256 * KIB;
const QUICK_MS = 2000;
const TOO_LARGE = Object.freeze({ error: "payload_too_large", message: `request body exceeds ${MAX_BODY_BYTES} bytes` });

const WEBHOOK_SECRET = randomBytes(32).toString("hex");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const calls = [];
const ROUTES = Object.freeze({
  // The payment webhook's own check (nervixpay-signature.mjs) over the bytes the dispatcher hands a raw-body route.
  "POST /webhooks/signed": rawBodyRoute(
    async ({ raw, headers }) => ({ verdict: verifySignature(raw, headers[SIGNATURE_HEADER], WEBHOOK_SECRET), sha256: sha256(raw), bytes: raw.length }),
    { hmacVerified: true },
  ),
  "POST /thing": async (body) => (calls.push(body), { ok: true }),
  "PATCH /thing": async (body) => (calls.push(body), { ok: true }),
  "PUT /thing": async (body) => (calls.push(body), { ok: true }),
  "GET /thing": async () => ({ ok: true }),
  "DELETE /thing": async () => ({ ok: true }),
  "POST /uploads": rawBodyRoute(async ({ raw }) => (calls.push(raw.length), { bytes: raw.length })),
  // Stands for the payment webhook: the handler is where the signature would be verified.
  "POST /webhooks/nervixpay": rawBodyRoute(async ({ raw }) => (calls.push(raw.length), { bytes: raw.length }), { hmacVerified: true }),
});
const JSON_TYPE = Object.freeze({ "content-type": "application/json" });
const LOOPBACK = "127.0.0.1";

let server;
let base;
/** Every connection the server accepted, to see how much it read from each, and in how many reads. */
const sockets = [];
const reads = new Map();

const listen = (s) => new Promise((done) => s.listen(0, "127.0.0.1", () => done(s.address().port)));
const close = (s) => new Promise((done) => s.close(() => done()));

test.before(async () => {
  server = http.createServer(createRequestHandler(ROUTES, { allowedOrigins: [], trustedHosts: [LOOPBACK] }));
  server.on("connection", (socket) => {
    sockets.push(socket);
    socket.on("data", () => reads.set(socket, (reads.get(socket) ?? 0) + 1));
  });
  base = `http://127.0.0.1:${await listen(server)}`;
});
test.after(async () => {
  server.closeAllConnections();
  await close(server);
});
test.beforeEach(() => {
  calls.length = 0;
});

/** `bytes` of valid JSON, exactly. */
const jsonOfBytes = (bytes) => `{"p":"${"x".repeat(bytes - 8)}"}`;
const post = (body, { path = "/thing", method = "POST", headers = JSON_TYPE, at = base } = {}) => fetch(`${at}${path}`, { method, headers, body });
const answersNormally = async () => assert.equal((await post('{"x":1}')).status, 200, "a normal request is still answered");

/**
 * An upload of `bytes` over node:http, chunked unless `sized` (then with a
 * Content-Length). `end: false` leaves the request open after the last byte,
 * like a client that stalls. Resolves the response; rejects when the
 * connection fails before one arrives.
 */
function upload({ bytes, method = "POST", path = "/thing", headers = JSON_TYPE, sized = false, end = true, agent }) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const allHeaders = sized ? { ...headers, "content-length": String(bytes) } : headers;
    const req = http.request({ host: LOOPBACK, port, method, path, headers: allHeaders, agent });
    let answered = false;
    req.on("response", (res) => {
      answered = true;
      // Read now: a keep-alive agent takes the socket back when the response ends.
      const { localPort } = res.socket;
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(text), localPort, request: req }));
    });
    req.on("error", (error) => (answered ? undefined : reject(error)));
    req.setTimeout(QUICK_MS, () => req.destroy(new Error(`no response within ${QUICK_MS} ms`)));
    let left = bytes;
    const pump = () => {
      while (left > 0) {
        const chunk = Buffer.alloc(Math.min(8 * KIB, left), "x");
        left -= chunk.length;
        if (!req.write(chunk)) return void req.once("drain", pump);
      }
      if (end) req.end();
    };
    pump();
  });
}

/** Resolves when the server has closed `socket`; rejects when it is still open after QUICK_MS (a test must fail, not hang). */
function closedSoon(socket) {
  if (socket.destroyed) return null;
  return new Promise((done, fail) => {
    const patience = setTimeout(() => fail(new Error(`the server kept the connection open; it had read ${socket.bytesRead} bytes`)), QUICK_MS);
    socket.once("close", () => (clearTimeout(patience), done()));
  });
}

/** Runs `send`, then resolves the most bytes the server read from one connection because of it, once the server has closed that connection. */
async function bytesReadDuring(send) {
  const before = new Map(sockets.map((socket) => [socket, socket.bytesRead]));
  const outcome = await send();
  const used = sockets.filter((socket) => socket.bytesRead > (before.get(socket) ?? 0));
  await Promise.all(used.map(closedSoon));
  return { outcome, read: Math.max(...used.map((socket) => socket.bytesRead - (before.get(socket) ?? 0))) };
}

test("an oversized JSON body is refused with 413, the usual envelope and headers, and never reaches the handler", async () => {
  for (const method of ["POST", "PATCH", "PUT"]) {
    const res = await post(jsonOfBytes(MAX_BODY_BYTES + 1), { method });
    assert.equal(res.status, 413, method);
    assert.deepEqual(await res.json(), TOO_LARGE);
    assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin");
  }
  assert.equal(calls.length, 0);
  await answersNormally();
});

test("the refusal never repeats what was sent", async () => {
  const marker = "ECHO-ME-7f3a";
  const res = await post(`{"p":"${marker}${"x".repeat(MAX_BODY_BYTES)}"}`);
  const text = await res.text();
  assert.equal(res.status, 413);
  assert.equal(text.includes(marker), false);
  assert.deepEqual(JSON.parse(text), TOO_LARGE);
});

test("a body exactly at the cap reaches the handler whole", async () => {
  const res = await post(jsonOfBytes(MAX_BODY_BYTES));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].p.length, MAX_BODY_BYTES - 8);
});

test("a chunked body with no Content-Length is answered 413 as soon as it passes the cap, though the upload never ends", async () => {
  const started = Date.now();
  const res = await upload({ bytes: MAX_BODY_BYTES + 16 * KIB, end: false });
  assert.equal(res.status, 413);
  assert.deepEqual(res.body, TOO_LARGE);
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.ok(Date.now() - started < QUICK_MS, "answered when the cap was passed, not when the body ended");
  res.request.destroy();
  assert.equal(calls.length, 0);
  await answersNormally();
});

test("what the server reads of a refused body is bounded by the cap plus the drain allowance", async () => {
  const stillSending = (send) => send().then((res) => res.status, () => "connection closed");
  const uploads = {
    "with a Content-Length": () => post(Buffer.alloc(8 * MIB, "x")),
    "chunked": () => upload({ bytes: 8 * MIB }),
  };
  for (const [name, send] of Object.entries(uploads)) {
    const { outcome, read } = await bytesReadDuring(() => stillSending(send));
    assert.ok(outcome === 413 || outcome === "connection closed", `${name}: ${outcome}`);
    assert.ok(read > DRAIN_MAX_BYTES, `${name}: read ${read}`);
    assert.ok(read <= MAX_BODY_BYTES + DRAIN_MAX_BYTES + READ_SLACK_BYTES, `${name}: read ${read} of ${8 * MIB} bytes`);
  }
  assert.equal(calls.length, 0);
  await answersNormally();
});

test("a body the drain allowance covers gets its 413 every time, and the server stays responsive under a burst", async () => {
  const sizes = [MAX_BODY_BYTES + 1, 100 * KIB, 200 * KIB, DRAIN_MAX_BYTES];
  const burst = await Promise.all(Array.from({ length: 24 }, (_, i) => post(Buffer.alloc(sizes[i % sizes.length], "x"))));
  assert.deepEqual([...new Set(burst.map((res) => res.status))], [413]);
  await Promise.all(burst.map((res) => res.arrayBuffer()));
  assert.equal(calls.length, 0);
  await answersNormally();
});

test("after a refused body was drained, the same keep-alive connection serves the next request", async () => {
  for (const sized of [false, true]) {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    try {
      // Large enough that the rest is still on the wire when the 413 goes out: without a drain the connection would stall.
      const refused = await upload({ bytes: DRAIN_MAX_BYTES, sized, agent });
      assert.equal(refused.status, 413);
      assert.notEqual(refused.headers.connection, "close");
      const next = await upload({ bytes: 0, agent });
      assert.equal(next.status, 200, "the next request on the connection is parsed and answered");
      assert.equal(next.localPort, refused.localPort, `on the same TCP connection (sized: ${sized})`);
    } finally {
      agent.destroy();
    }
  }
  assert.deepEqual(calls, [{}, {}]);
});

test("an oversized raw webhook body is refused with 413 before the handler, where the signature is verified", async () => {
  const headers = { "content-type": "application/json", "x-nervixpay-signature": "t=1,v1=00" };
  const sized = await post(Buffer.alloc(MAX_BODY_BYTES + 1, "x"), { path: "/webhooks/nervixpay", headers });
  assert.equal(sized.status, 413);
  assert.deepEqual(await sized.json(), TOO_LARGE);
  assert.equal(sized.headers.get("x-content-type-options"), "nosniff");
  const chunked = await upload({ path: "/webhooks/nervixpay", headers, bytes: MAX_BODY_BYTES + 16 * KIB, end: false });
  assert.equal(chunked.status, 413);
  chunked.request.destroy();
  assert.equal(calls.length, 0, "the webhook handler never ran");
});

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

/**
 * POSTs `parts` on a connection of its own, writing each only once the server
 * has read the one before, so every part arrives as a separate read whatever
 * the machine is doing; resolves the JSON answer. `chunked` sends them with
 * Transfer-Encoding: chunked in place of a Content-Length.
 */
async function postInParts(path, headers, parts, { chunked = false } = {}) {
  const { port } = server.address();
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const accepted = sockets.length;
  // Without a Content-Length node:http sends each part as one chunk of a chunked body.
  const framing = chunked ? {} : { "content-length": String(total) };
  const req = http.request({ host: LOOPBACK, port, method: "POST", path, headers: { ...headers, ...framing }, agent: false });
  const answered = new Promise((resolve, reject) => {
    req.on("response", (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve(JSON.parse(text)));
    });
    req.on("error", reject);
  });
  req.setNoDelay(true);
  req.flushHeaders();
  while (sockets.length === accepted || sockets[accepted].bytesRead === 0) await nextTurn();
  const serverSide = sockets[accepted];
  for (const part of parts) {
    const read = serverSide.bytesRead + part.length;
    req.write(part);
    while (serverSide.bytesRead < read) await nextTurn();
  }
  req.end();
  return answered;
}

test("a webhook's signature is verified over the bytes received: multi-byte characters split across reads change nothing", async () => {
  const payload = { event: "payment.paid", orderId: "np_\u00e9", itemName: "Caf\u00e9 \u6f22\u5b57 \u{1f600} \u20ac", customerReference: "\u{1f469}\u200d\u{1f680}" };
  const signed = signEvent(payload, WEBHOOK_SECRET);
  assert.ok(signed.raw.length > Buffer.from(JSON.stringify(payload), "latin1").length, "the body holds multi-byte characters");
  // Cut inside characters: after the first byte of every character that takes more than one.
  const cuts = [...signed.raw.keys()].filter((i) => signed.raw[i] >= 0xc0).map((i) => i + 1);
  const parts = [0, ...cuts].map((from, n, all) => signed.raw.subarray(from, all[n + 1] ?? signed.raw.length));
  assert.ok(parts.length >= 8 && Buffer.concat(parts).equals(signed.raw));
  const readsBefore = new Map(reads);
  const answer = await postInParts("/webhooks/signed", signed.headers, parts);
  assert.deepEqual(answer.verdict.ok, true, JSON.stringify(answer.verdict));
  assert.deepEqual([answer.bytes, answer.sha256], [signed.raw.length, sha256(signed.raw)], "byte for byte what was signed");
  const most = Math.max(...[...reads].map(([socket, count]) => count - (readsBefore.get(socket) ?? 0)));
  assert.ok(most >= parts.length, `the body arrived in ${most} reads for ${parts.length} parts`);
  const tampered = Buffer.from(signed.raw);
  tampered[cuts[0]] ^= 1;
  const forged = await postInParts("/webhooks/signed", signed.headers, [tampered]);
  assert.deepEqual(forged.verdict, { ok: false, code: "invalid_signature" }, "one changed byte fails the same check");
});

test("a webhook delivered with Transfer-Encoding: chunked is verified over its payload bytes: the chunk framing is no part of them", async () => {
  const signed = signEvent({ event: "payment.paid", orderId: "np_chunked", itemName: "Caf\u00e9 \u6f22\u5b57 \u{1f600}" }, WEBHOOK_SECRET);
  const cuts = [1, 2, 7, Math.floor(signed.raw.length / 2), signed.raw.length - 1];
  const parts = [0, ...cuts].map((from, n, all) => signed.raw.subarray(from, all[n + 1] ?? signed.raw.length));
  assert.ok(Buffer.concat(parts).equals(signed.raw));
  const answer = await postInParts("/webhooks/signed", signed.headers, parts, { chunked: true });
  assert.deepEqual(answer.verdict.ok, true, JSON.stringify(answer.verdict));
  assert.deepEqual([answer.bytes, answer.sha256], [signed.raw.length, sha256(signed.raw)], "byte for byte what was signed");
});

test("a raw webhook body exactly at the cap reaches its handler whole", async () => {
  const res = await post(Buffer.alloc(MAX_BODY_BYTES, "x"), { path: "/webhooks/nervixpay", headers: { "content-type": "application/octet-stream" } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { bytes: MAX_BODY_BYTES });
});

test("requests refused before the body is read answer as before", async () => {
  const big = jsonOfBytes(MAX_BODY_BYTES + 1);
  assert.equal((await post(big, { headers: { "content-type": "text/plain" } })).status, 415);
  assert.equal((await post(big, { path: "/nope" })).status, 404);
  assert.equal(calls.length, 0);
});

test("a body the dispatcher never reads is dropped within the drain allowance too, whatever the answer", async () => {
  const foreignCookie = { cookie: "nervix_session=s1", origin: "https://evil.example" };
  const unread = {
    "an untrusted Host": [421, { headers: { ...JSON_TYPE, host: "rebind.attacker.test" } }],
    "a request target that is not a path": [400, { path: "http://evil.example/thing" }],
    "no such route": [404, { path: "/nope" }],
    "a write that is not JSON": [415, { headers: { "content-type": "text/plain" } }],
    "a cross-site cookie write": [403, { headers: { ...JSON_TYPE, ...foreignCookie } }],
    "a cross-site raw upload": [403, { path: "/uploads", headers: { "content-type": "image/png", ...foreignCookie } }],
    "DELETE, which takes no body": [200, { method: "DELETE" }],
    "GET, which takes no body": [200, { method: "GET" }],
  };
  for (const [name, [status, request]] of Object.entries(unread)) {
    const send = () => upload({ bytes: 8 * MIB, sized: true, ...request }).then((res) => res.status, () => "connection closed");
    const { outcome, read } = await bytesReadDuring(send);
    assert.ok(outcome === status || outcome === "connection closed", `${name}: ${outcome}`);
    assert.ok(read <= DRAIN_MAX_BYTES + READ_SLACK_BYTES, `${name}: the server read ${read} of ${8 * MIB} bytes`);
  }
  assert.equal(calls.length, 0);
  await answersNormally();
});

test("an unread body that fits the allowance is dropped whole: the answer arrives and the connection serves the next request", async () => {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  try {
    const unread = [[415, { headers: { "content-type": "text/plain" } }], [404, { path: "/nope" }], [400, { path: "http://evil.example/thing" }], [200, { method: "DELETE" }]];
    for (const [status, request] of unread) {
      const first = await upload({ bytes: DRAIN_MAX_BYTES, sized: true, agent, ...request });
      assert.equal(first.status, status);
      const next = await upload({ bytes: 0, agent });
      assert.equal(next.status, 200);
      assert.equal(next.localPort, first.localPort, `on the same TCP connection after the ${status}`);
    }
  } finally {
    agent.destroy();
  }
});

test("a client that goes away mid-body is not answered: nothing is written to its dead response", async () => {
  const seen = [];
  const handle = createRequestHandler(ROUTES, { allowedOrigins: [] });
  const leaving = http.createServer((req, res) => seen.push({ res, settled: handle(req, res) }));
  const port = await listen(leaving);
  try {
    await new Promise((gone) => {
      const head = 'POST /thing HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"a":';
      const socket = net.connect(port, LOOPBACK, () => socket.write(head, () => setTimeout(() => socket.resetAndDestroy(), 30)));
      socket.on("close", gone);
      socket.on("error", () => {});
    });
    assert.equal(seen.length, 1);
    await seen[0].settled;
    assert.equal(seen[0].res.destroyed, true);
    assert.equal(seen[0].res.headersSent, false, "no status line was prepared for a client that left");
    assert.equal(seen[0].res.writableEnded, false);
    assert.equal(calls.length, 0);
  } finally {
    leaving.closeAllConnections();
    await close(leaving);
  }
});

/** The public demo proxy in front of this dispatcher, as in DEPLOY.md. */
async function withDemoProxy(fn) {
  const dist = mkdtempSync(join(tmpdir(), "nervix-body-cap-"));
  writeFileSync(join(dist, "index.html"), "<!doctype html>");
  const web = await createServeServer({ distDir: dist, apiUrl: base });
  try {
    await fn(`http://127.0.0.1:${await listen(web)}/api`);
  } finally {
    web.closeAllConnections();
    await close(web);
    rmSync(dist, { recursive: true, force: true });
  }
}

test("behind the public demo proxy, a body between the two caps gets the API's 413 relayed whole", async () => {
  assert.ok(PROXY_MAX_BODY_BYTES > MAX_BODY_BYTES, "the proxy forwards more than the API accepts");
  assert.ok(DRAIN_MAX_BYTES >= PROXY_MAX_BODY_BYTES, "the API drains anything the proxy can forward");
  await withDemoProxy(async (at) => {
    for (const bytes of [MAX_BODY_BYTES + 1, 150 * KIB, PROXY_MAX_BODY_BYTES]) {
      const res = await post(jsonOfBytes(bytes), { at });
      assert.equal(res.status, 413, `${bytes} bytes`);
      assert.deepEqual(await res.json(), TOO_LARGE);
    }
    assert.equal(calls.length, 0);
    const ok = await post(jsonOfBytes(MAX_BODY_BYTES), { at });
    assert.equal(ok.status, 200);
    assert.equal(calls.length, 1);
  });
});
