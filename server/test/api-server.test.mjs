/**
 * The API server (api-server.mjs) bounds how long a request may take to
 * arrive, and answers what Node's own parser refuses in the API's envelope.
 *
 * Node's defaults (60 s for the headers, 300 s for the whole request, checked
 * every 30 s) let one client hold a connection for minutes by sending a byte
 * now and then; and without a `clientError` handler Node answers a malformed
 * request with a bare status line: no JSON body, no security headers.
 */
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { readFileSync } from "node:fs";
import WebSocket from "ws";

import { createApiServer, CONNECTIONS_CHECK_INTERVAL_MS, HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from "../src/api-server.mjs";
import { attachPresence } from "../src/presence.mjs";
import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { MAX_BODY_BYTES } from "../src/routes/http.mjs";
import { join, nextRoom, open, selfIn, send, settle } from "./helpers/presenceClient.mjs";

const NODE_HEADERS_TIMEOUT_MS = 60_000;
const NODE_REQUEST_TIMEOUT_MS = 300_000;
const NODE_CHECK_INTERVAL_MS = 30_000;
/** Short deadlines so the tests take milliseconds; Node enforces a deadline on its next connection check. */
const FAST = Object.freeze({ headersTimeoutMs: 150, requestTimeoutMs: 300, connectionsCheckingInterval: 50 });
/** Timer jitter on a busy machine, on top of the one check interval a deadline may wait. */
const JITTER_MS = 500;
const EARLY_MS = 25;
const PATIENCE_MS = 3000;
/** Well under every FAST deadline: a dripping client is never idle for long. */
const DRIP_MS = 20;
const NODE_MAX_HEADER_BYTES = 16 * 1024;

const calls = [];
const ROUTES = Object.freeze({
  "POST /thing": async (body) => (calls.push(body), { ok: true }),
  "POST /slow": async () => (await new Promise((r) => setTimeout(r, FAST.requestTimeoutMs * 3)), { ok: true }),
});
const dispatcher = () => createRequestHandler(ROUTES, { allowedOrigins: [] });

async function withServer(options, fn, handler = dispatcher()) {
  const server = createApiServer(handler, options);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(server.address().port, server);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

/**
 * Writes `head` on a raw socket, then nothing more, or `drip` every DRIP_MS
 * for as long as the server keeps the connection (a client that never stalls
 * and never finishes); resolves what the server sent and how long until it
 * closed the connection.
 */
function exchange(port, head, { drip = null } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let dripping = null;
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write(head);
      if (drip) dripping = setInterval(() => socket.writable && socket.write(drip), DRIP_MS);
    });
    let received = "";
    socket.on("data", (chunk) => (received += chunk));
    socket.on("close", () => {
      clearInterval(dripping);
      resolve({ received, ms: Date.now() - started });
    });
    socket.on("error", () => {});
    setTimeout(() => {
      socket.destroy();
      reject(new Error(`the server kept the connection open for ${PATIENCE_MS} ms; it had sent ${JSON.stringify(received)}`));
    }, PATIENCE_MS).unref();
  });
}

/** { status, headers, body } of the one raw HTTP/1.1 response in `received`. */
function parseReply(received) {
  const [head, ...rest] = received.split("\r\n\r\n");
  const [statusLine, ...lines] = head.split("\r\n");
  const headers = Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf(":")).toLowerCase(), line.slice(line.indexOf(":") + 1).trim()]));
  return { status: Number(statusLine.split(" ")[1]), statusLine, headers, body: rest.join("\r\n\r\n") };
}

/** Asserts `received` is exactly one refusal in the API's envelope, with the headers every API response carries, on a closing connection. */
function assertEnvelope(received, status, expected) {
  const reply = parseReply(received);
  assert.equal(reply.status, status, reply.statusLine);
  assert.deepEqual(JSON.parse(reply.body), expected);
  assert.equal(reply.headers["content-type"], "application/json; charset=utf-8");
  assert.equal(reply.headers["x-content-type-options"], "nosniff");
  assert.equal(reply.headers["referrer-policy"], "strict-origin");
  assert.equal(reply.headers.connection, "close");
  assert.equal(Number(reply.headers["content-length"]), Buffer.byteLength(reply.body));
  assert.equal(received.split("HTTP/1.1 ").length - 1, 1, "one response only");
}

const BAD_REQUEST = Object.freeze({ error: "bad_request", message: "malformed HTTP request" });
const REQUEST_TIMEOUT = Object.freeze({ error: "request_timeout", message: "the request took too long to arrive" });
const HEADERS_TOO_LARGE = Object.freeze({ error: "headers_too_large", message: "request headers are too large" });
const POST_HEAD = "POST /thing HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n";

test.beforeEach(() => {
  calls.length = 0;
});

test("the deadlines are 15 s for the headers and 30 s for the whole request, enforced within 5 s: 20 s and 35 s in effect", () => {
  const server = createApiServer(() => {});
  assert.deepEqual([server.headersTimeout, server.requestTimeout], [HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS]);
  assert.deepEqual([HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS], [15_000, 30_000]);
  assert.ok(HEADERS_TIMEOUT_MS < NODE_HEADERS_TIMEOUT_MS && REQUEST_TIMEOUT_MS < NODE_REQUEST_TIMEOUT_MS);
  // Node acts on a passed deadline at its next connection check, so the check interval is part of the bound.
  assert.equal(server.connectionsCheckingInterval, CONNECTIONS_CHECK_INTERVAL_MS);
  assert.equal(CONNECTIONS_CHECK_INTERVAL_MS, 5_000);
  assert.ok(CONNECTIONS_CHECK_INTERVAL_MS < NODE_CHECK_INTERVAL_MS);
  assert.deepEqual([HEADERS_TIMEOUT_MS + CONNECTIONS_CHECK_INTERVAL_MS, REQUEST_TIMEOUT_MS + CONNECTIONS_CHECK_INTERVAL_MS], [20_000, 35_000]);
});

test("a body that stalls is cut off no later than the request deadline plus one check, with 408 in the envelope, and never reaches the handler", async () => {
  await withServer(FAST, async (port) => {
    const { received, ms } = await exchange(port, `${POST_HEAD}Content-Length: 100\r\n\r\n{"a":`);
    assertEnvelope(received, 408, REQUEST_TIMEOUT);
    assert.ok(ms >= FAST.requestTimeoutMs - EARLY_MS, `not before the deadline (${ms} ms)`);
    assert.ok(ms <= FAST.requestTimeoutMs + FAST.connectionsCheckingInterval + JITTER_MS, `closed after ${ms} ms`);
    assert.equal(calls.length, 0);
  });
});

test("headers that stall are cut off no later than the headers deadline plus one check", async () => {
  await withServer(FAST, async (port) => {
    const { received, ms } = await exchange(port, "POST /thing HTTP/1.1\r\nHost: x\r\n");
    assertEnvelope(received, 408, REQUEST_TIMEOUT);
    assert.ok(ms >= FAST.headersTimeoutMs - EARLY_MS, `not before the deadline (${ms} ms)`);
    assert.ok(ms <= FAST.headersTimeoutMs + FAST.connectionsCheckingInterval + JITTER_MS, `closed after ${ms} ms`);
  });
});

test("a request that never stalls but never finishes is cut off at the same deadlines: they are totals, not idle times", async () => {
  const slow = {
    "a body dripped a byte at a time": [`${POST_HEAD}Content-Length: 5000\r\n\r\n`, "x", FAST.requestTimeoutMs],
    "a chunked body dripped a chunk at a time": [`${POST_HEAD}Transfer-Encoding: chunked\r\n\r\n`, "1\r\nx\r\n", FAST.requestTimeoutMs],
    "a header dripped a byte at a time": ["POST /thing HTTP/1.1\r\nHost: x\r\nX-Padding: ", "a", FAST.headersTimeoutMs],
  };
  await withServer(FAST, async (port) => {
    for (const [name, [head, drip, deadlineMs]] of Object.entries(slow)) {
      const { received, ms } = await exchange(port, head, { drip });
      assertEnvelope(received, 408, REQUEST_TIMEOUT);
      assert.ok(ms >= deadlineMs - EARLY_MS, `${name}: not before the deadline (${ms} ms)`);
      assert.ok(ms <= deadlineMs + FAST.connectionsCheckingInterval + JITTER_MS, `${name}: closed after ${ms} ms`);
    }
    assert.equal(calls.length, 0);
  });
});

test("a request answered before its body arrived gets that one answer: the deadline closes the connection without writing a second", async () => {
  const answeredEarly = {
    "no such route": [404, `POST /nope HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"a":`],
    "a write that is not JSON": [415, `POST /thing HTTP/1.1\r\nHost: x\r\nContent-Type: text/plain\r\nContent-Length: 100\r\n\r\nabc`],
    "a Content-Length over the cap": [413, `${POST_HEAD}Content-Length: ${MAX_BODY_BYTES + 1}\r\n\r\n{"a":`],
    "a chunked body past the cap": [413, `${POST_HEAD}Transfer-Encoding: chunked\r\n\r\n${(MAX_BODY_BYTES + 1).toString(16)}\r\n${"x".repeat(MAX_BODY_BYTES + 1)}`],
  };
  await withServer(FAST, async (port) => {
    for (const [name, [status, head]] of Object.entries(answeredEarly)) {
      // The body never ends, and the drain (5 s) outlasts the request deadline: Node's deadline is what closes the connection.
      const { received, ms } = await exchange(port, head);
      assert.equal(parseReply(received).status, status, name);
      assert.equal(received.split("HTTP/1.1 ").length - 1, 1, `${name}: one response only, got ${JSON.stringify(received)}`);
      assert.equal(received.includes("request_timeout"), false, name);
      assert.ok(ms <= FAST.requestTimeoutMs + FAST.connectionsCheckingInterval + JITTER_MS, `${name}: closed after ${ms} ms`);
    }
    assert.equal(calls.length, 0);
  });
});

test("after an early answer whose body then arrives whole, the connection is a normal one again: a later stall gets its 408", async () => {
  await withServer(FAST, async (port) => {
    const first = `POST /nope HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}`;
    const { received } = await exchange(port, `${first}${POST_HEAD}Content-Length: 100\r\n\r\n{"a":`);
    const statuses = [...received.matchAll(/HTTP\/1\.1 (\d{3})/g)].map((match) => Number(match[1]));
    assert.deepEqual(statuses, [404, 408]);
    assert.equal(received.endsWith(JSON.stringify(REQUEST_TIMEOUT)), true);
    assert.equal(calls.length, 0);
  });
});

test("a Content-Length smaller than what was sent: the handler gets the declared bytes only, and the excess is refused as a malformed request", async () => {
  await withServer({}, async (port) => {
    const { received } = await exchange(port, `${POST_HEAD}Content-Length: 7\r\n\r\n{"a":1}{"smuggled":true}`);
    assert.deepEqual(calls, [{ a: 1 }], "the body is the seven bytes declared, never what follows them");
    assert.equal(received.includes("smuggled"), false);
    assert.ok(received.includes("HTTP/1.1 400 Bad Request\r\n"), "the excess is not parsed as a request");
    assert.ok(/\r\nconnection: close\r\n/i.test(received), "and the connection is closed");
  });
});

test("the deadlines bound receiving the request only: a handler slower than them still answers", async () => {
  await withServer(FAST, async (port) => {
    const post = (path) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal((await post("/slow")).status, 200);
    assert.equal((await post("/thing")).status, 200);
  });
});

test("an upgraded presence socket is not a request: it is still open and talking well past the request deadline", async () => {
  await withServer(FAST, async (port, server) => {
    const presence = attachPresence(server, { onError: () => {}, tickMs: 20 });
    const url = `ws://127.0.0.1:${port}/presence`;
    try {
      const watcher = await open(url);
      const walker = await open(url);
      await join(watcher);
      const me = await join(walker);
      await settle((FAST.requestTimeoutMs + FAST.connectionsCheckingInterval) * 4);
      assert.deepEqual([watcher.readyState, walker.readyState], [WebSocket.OPEN, WebSocket.OPEN]);
      const seen = nextRoom(watcher, (view) => selfIn(view, me.id)?.x === 3);
      send(walker, { type: "move", x: 3, z: 4 });
      assert.equal(selfIn(await seen, me.id).z, 4, "frames still flow both ways");
    } finally {
      for (const client of presence.clients) client.terminate();
    }
  });
});

test("a request Node's parser refuses is answered 400 in the envelope with the security headers, and the connection is closed", async () => {
  const refused = {
    "two Content-Length headers": `${POST_HEAD}Content-Length: 2\r\nContent-Length: 3\r\n\r\n{}`,
    "Content-Length with Transfer-Encoding": `${POST_HEAD}Content-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n2\r\n{}\r\n0\r\n\r\n`,
    "a Content-Length that is not a number": `${POST_HEAD}Content-Length: abc\r\n\r\n{}`,
    "not HTTP at all": "\u0016\u0003\u0001 hello\r\n\r\n",
  };
  await withServer({}, async (port) => {
    for (const [name, request] of Object.entries(refused)) {
      const { received } = await exchange(port, request);
      assert.ok(received.startsWith("HTTP/1.1 400 Bad Request\r\n"), `${name}: ${received.split("\r\n")[0]}`);
      assertEnvelope(received, 400, BAD_REQUEST);
    }
    assert.equal(calls.length, 0);
  });
});

test("headers over Node's limit are answered 431 in the envelope", async () => {
  await withServer({}, async (port) => {
    const { received } = await exchange(port, `GET /thing HTTP/1.1\r\nHost: x\r\nX-Padding: ${"a".repeat(NODE_MAX_HEADER_BYTES + 1024)}\r\n\r\n`);
    assert.ok(received.startsWith("HTTP/1.1 431 Request Header Fields Too Large\r\n"));
    assertEnvelope(received, 431, HEADERS_TOO_LARGE);
  });
});

test("a parse error while an answer is already on the wire closes the connection without writing a second answer into it", async () => {
  const streaming = (_req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.write("first half, ");
  };
  await withServer({}, async (port) => {
    const { received } = await new Promise((resolve, reject) => {
      const socket = net.connect(port, "127.0.0.1", () => socket.write("GET /stream HTTP/1.1\r\nHost: x\r\n\r\n"));
      let text = "";
      socket.on("data", (chunk) => {
        const first = !text.includes("first half");
        text += chunk;
        if (first && text.includes("first half")) socket.write("NOT A REQUEST\r\n\r\n");
      });
      socket.on("close", () => resolve({ received: text }));
      socket.on("error", () => {});
      setTimeout(() => (socket.destroy(), reject(new Error("the connection was left open"))), PATIENCE_MS).unref();
    });
    assert.ok(received.startsWith("HTTP/1.1 200 OK\r\n"));
    assert.equal(received.includes("HTTP/1.1 400"), false, "nothing was written into the answer in progress");
    assert.equal(received.includes("bad_request"), false);
  }, streaming);
});

test("a client that resets its connection mid-request gets no answer and takes nothing down", async () => {
  await withServer({}, async (port) => {
    await new Promise((resolve) => {
      const socket = net.connect(port, "127.0.0.1", () => {
        socket.write(`${POST_HEAD}Content-Length: 100\r\n\r\n{"a":`, () => setTimeout(() => socket.resetAndDestroy(), 20));
      });
      socket.on("close", resolve);
      socket.on("error", () => {});
    });
    await settle(50);
    const res = await fetch(`http://127.0.0.1:${port}/thing`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(res.status, 200);
    assert.deepEqual(calls, [{}]);
  });
});

test("the server entry point builds its HTTP server with createApiServer", () => {
  const entry = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(entry, /createApiServer\(createRequestHandler\(/);
  assert.doesNotMatch(entry, /http\.createServer\(/);
});
