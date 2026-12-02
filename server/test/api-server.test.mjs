/**
 * The API server bounds how long a request may take to arrive (api-server.mjs):
 * Node's defaults (60 s for the headers, 300 s for the whole request) let one
 * client hold a connection for minutes by sending a byte now and then.
 */
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { readFileSync } from "node:fs";

import { createApiServer, HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from "../src/api-server.mjs";
import { createRequestHandler } from "../src/routes/dispatch.mjs";

const NODE_HEADERS_TIMEOUT_MS = 60_000;
const NODE_REQUEST_TIMEOUT_MS = 300_000;
/** Short deadlines so the tests take milliseconds; Node checks connections every `connectionsCheckingInterval`. */
const FAST = Object.freeze({ headersTimeoutMs: 150, requestTimeoutMs: 300, connectionsCheckingInterval: 50 });
const PATIENCE_MS = 3000;

const calls = [];
const ROUTES = Object.freeze({
  "POST /thing": async (body) => (calls.push(body), { ok: true }),
  "POST /slow": async () => (await new Promise((r) => setTimeout(r, FAST.requestTimeoutMs * 3)), { ok: true }),
});

async function withServer(options, fn) {
  const server = createApiServer(createRequestHandler(ROUTES, { allowedOrigins: [] }), options);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

/** Writes `head` on a raw socket and stalls; resolves what the server sent and how long until it closed the connection. */
function stall(port, head) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const socket = net.connect(port, "127.0.0.1", () => socket.write(head));
    let received = "";
    socket.on("data", (chunk) => (received += chunk));
    socket.on("close", () => resolve({ received, ms: Date.now() - started }));
    socket.on("error", () => {});
    setTimeout(() => {
      socket.destroy();
      reject(new Error(`the server kept a stalled connection open for ${PATIENCE_MS} ms`));
    }, PATIENCE_MS).unref();
  });
}

test.beforeEach(() => {
  calls.length = 0;
});

test("the API server's deadlines are 15 s for the headers and 30 s for the whole request, well under Node's defaults", () => {
  const server = createApiServer(() => {});
  assert.deepEqual([server.headersTimeout, server.requestTimeout], [HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS]);
  assert.deepEqual([HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS], [15_000, 30_000]);
  assert.ok(HEADERS_TIMEOUT_MS < NODE_HEADERS_TIMEOUT_MS && REQUEST_TIMEOUT_MS < NODE_REQUEST_TIMEOUT_MS);
});

test("a body that stalls is cut off at the request deadline with 408, and never reaches the handler", async () => {
  await withServer(FAST, async (port) => {
    const head = 'POST /thing HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"a":';
    const { received, ms } = await stall(port, head);
    assert.match(received, /^HTTP\/1\.1 408 /);
    assert.ok(ms < PATIENCE_MS, `closed after ${ms} ms`);
    assert.equal(calls.length, 0);
  });
});

test("headers that stall are cut off at the headers deadline", async () => {
  await withServer(FAST, async (port) => {
    const { received, ms } = await stall(port, "POST /thing HTTP/1.1\r\nHost: x\r\n");
    assert.match(received, /^HTTP\/1\.1 408 /);
    assert.ok(ms < PATIENCE_MS, `closed after ${ms} ms`);
  });
});

test("the deadlines bound receiving the request only: a handler slower than them still answers", async () => {
  await withServer(FAST, async (port) => {
    const post = (path) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal((await post("/slow")).status, 200);
    assert.equal((await post("/thing")).status, 200);
  });
});

test("the server entry point builds its HTTP server with createApiServer", () => {
  const entry = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(entry, /createApiServer\(createRequestHandler\(/);
  assert.doesNotMatch(entry, /http\.createServer\(/);
});
