/**
 * scripts/deploy/serve.mjs bounds what it opens on the API (T30).
 *
 * Behind the proxy every client reaches the API from loopback, which the
 * API's per-address connection cap does not count, so the proxy is where one
 * client is told from another: by the address tailscaled wrote into
 * X-Forwarded-For (forwardedFor). Without these limits one client could fill
 * the API's connection total through the proxy and shut everyone out.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createServeServer } from "../../scripts/deploy/serve.mjs";
import { PROXY_LIMITS, createProxyLimits } from "../../scripts/deploy/proxy-limits.mjs";
import { CONNECTION_DEFAULTS, MIN_HTTP_HEADROOM } from "../src/connection-cap.mjs";
import { DEFAULT_MAX_CONNECTIONS as PRESENCE_DEFAULT_MAX_CONNECTIONS } from "../src/presence-config.mjs";
import { PUBLIC_DEMO_PRESENCE } from "../src/public-demo.mjs";

const PATIENCE_MS = 3000;
const ALICE = "203.0.113.7";
const BOB = "203.0.113.8";
const CAROL = "203.0.113.9";

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const close = (server) => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); });

async function until(check, what) {
  const deadline = Date.now() + PATIENCE_MS;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/**
 * A stand-in API that holds every request and every upgrade open until the
 * test lets it go, and counts what it holds: `open` is what the proxy has
 * open on the API right now, `peak` the most it ever had.
 */
function holdingApi() {
  const state = { requests: [], upgrades: [], peak: 0, connections: new Set(), early: 0 };
  const note = () => { state.peak = Math.max(state.peak, state.requests.length + state.upgrades.length); };
  const drop = (list, item) => { const i = list.indexOf(item); if (i >= 0) list.splice(i, 1); };
  const server = http.createServer((req, res) => {
    // As the API's dispatcher does for a route it refuses: the answer at once, the body not waited for.
    if (req.url === "/early") {
      state.early += 1;
      return void res.writeHead(404, { "content-type": "application/json" }).end("{}");
    }
    req.resume();
    state.requests.push(res);
    note();
    res.on("close", () => drop(state.requests, res));
  });
  // Every connection the proxy has open here, in use or idle: what the API's own total counts.
  server.on("connection", (socket) => {
    state.connections.add(socket);
    socket.on("close", () => state.connections.delete(socket));
  });
  server.on("upgrade", (_req, socket) => {
    state.upgrades.push(socket);
    note();
    socket.on("error", () => {});
    // As the presence server does: a peer that has ended its side is gone.
    socket.on("end", () => socket.destroy());
    socket.on("close", () => drop(state.upgrades, socket));
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
  });
  return Object.freeze({
    server,
    state,
    /** Answers the held requests (all, or the first `count`). */
    answer(count = state.requests.length) {
      for (const res of state.requests.slice(0, count)) res.writeHead(200, { "content-type": "application/json" }).end("{}");
    },
  });
}

async function withServe(limits, fn) {
  const api = holdingApi();
  const apiPort = await listen(api.server);
  const dist = mkdtempSync(join(tmpdir(), "nervix-serve-l-"));
  writeFileSync(join(dist, "index.html"), "<!doctype html><div id=root></div>");
  const web = await createServeServer({ distDir: dist, apiUrl: `http://127.0.0.1:${apiPort}`, limits });
  const port = await listen(web);
  const sockets = new Set();
  try {
    await fn({ port, api, sockets });
  } finally {
    for (const socket of sockets) socket.destroy();
    await close(web);
    await close(api.server);
    rmSync(dist, { recursive: true, force: true });
  }
}

/**
 * One request through the proxy as `client` (the address tailscaled would
 * have written; the test's own socket is loopback, as tailscaled's is).
 * `done` resolves { status, headers, body }; `abort()` drops the connection.
 */
function request({ port, sockets }, client, { path = "/api/thing", forwarded = client } = {}) {
  let socket = null;
  const done = new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path, method: "POST", agent: false, headers: { "content-type": "application/json", ...(forwarded ? { "x-forwarded-for": forwarded } : {}) } }, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk) => (body += chunk)).on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("socket", (s) => { socket = s; sockets.add(s); });
    req.on("error", reject);
    req.end("{}");
  });
  done.catch(() => {});
  return Object.freeze({ done, abort: () => socket?.destroy() });
}

/** A /presence upgrade through the proxy as `client`: resolves the status line's code once the head has arrived. */
function upgrade({ port, sockets }, client) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write(`GET /presence HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nX-Forwarded-For: ${client}\r\n\r\n`);
    });
    sockets.add(socket);
    let received = "";
    const timer = setTimeout(() => reject(new Error(`no upgrade answer within ${PATIENCE_MS} ms`)), PATIENCE_MS);
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      received += chunk;
      if (!received.includes("\r\n\r\n")) return;
      clearTimeout(timer);
      resolve({ status: Number(received.split(" ")[1]), head: received, socket });
    });
  });
}

/**
 * A request whose body never finishes: the head and one byte of a declared
 * 100, on a connection the client then keeps open. Resolves the status of
 * the answer, if one comes while the body is still owed.
 */
function unfinished({ port, sockets }, client, path) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write(`POST ${path} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\nX-Forwarded-For: ${client}\r\n\r\n{`);
    });
    sockets.add(socket);
    let received = "";
    const timer = setTimeout(() => reject(new Error(`no answer to an unfinished request within ${PATIENCE_MS} ms`)), PATIENCE_MS);
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      received += chunk;
      if (!received.includes("\r\n\r\n")) return;
      clearTimeout(timer);
      resolve({ status: Number(received.split(" ")[1]), socket });
    });
  });
}

const untilClosed = (socket) => new Promise((resolve) => (socket.destroyed ? resolve() : socket.once("close", resolve)));

// --- the numbers ---

test("the defaults: 32 in flight per client, 256 API requests and 512 presence sockets in all, which together cannot fill the API", () => {
  assert.deepEqual(PROXY_LIMITS, { perClient: 32, apiRequests: 256, upgrades: 512 });
  assert.ok(Object.isFrozen(PROXY_LIMITS));
  assert.ok(PROXY_LIMITS.apiRequests + PROXY_LIMITS.upgrades <= CONNECTION_DEFAULTS.maxConnections - MIN_HTTP_HEADROOM, "the proxy alone never fills the API's total: something is left for a local health check");
  assert.ok(PROXY_LIMITS.upgrades >= PRESENCE_DEFAULT_MAX_CONNECTIONS, "the proxy never refuses a presence socket the API would have taken");
  assert.ok(PROXY_LIMITS.perClient >= PUBLIC_DEMO_PRESENCE.maxPerAddress + 6, "a browser's presence sockets and six HTTP connections fit");
  assert.ok(PROXY_LIMITS.perClient * 8 <= PROXY_LIMITS.apiRequests, "one client is far from the request pool");
});

// --- the counter ---

test("a client is refused past its own cap, across requests and upgrades together, and others are not affected", () => {
  const limits = createProxyLimits({ perClient: 2, apiRequests: 10, upgrades: 10 });
  assert.equal(limits.take("apiRequests", ALICE).ok, true);
  assert.equal(limits.take("upgrades", ALICE).ok, true);
  assert.deepEqual(limits.take("apiRequests", ALICE), { ok: false, reason: "client" });
  assert.deepEqual(limits.take("upgrades", ALICE), { ok: false, reason: "client" });
  assert.equal(limits.take("apiRequests", BOB).ok, true);
});

test("each pool is refused past its own total, and a full request pool leaves the upgrade pool alone", () => {
  const limits = createProxyLimits({ perClient: 10, apiRequests: 2, upgrades: 1 });
  assert.equal(limits.take("apiRequests", ALICE).ok, true);
  assert.equal(limits.take("apiRequests", BOB).ok, true);
  assert.deepEqual(limits.take("apiRequests", CAROL), { ok: false, reason: "busy" });
  assert.equal(limits.take("upgrades", CAROL).ok, true);
  assert.deepEqual(limits.take("upgrades", ALICE), { ok: false, reason: "busy" });
  assert.throws(() => limits.take("downloads", ALICE), /unknown pool/);
});

test("a release frees one place once, a refusal holds none, and nothing is kept for a client with nothing in flight", () => {
  const limits = createProxyLimits({ perClient: 1, apiRequests: 2, upgrades: 2 });
  const first = limits.take("apiRequests", ALICE);
  assert.equal(limits.take("apiRequests", ALICE).ok, false);
  assert.equal(limits.inFlight("apiRequests"), 1, "the refusal took no place in the pool");
  first.release();
  first.release();
  assert.equal(limits.inFlight("apiRequests"), 0, "a second release frees nothing more");
  assert.equal(limits.trackedClients(), 0);
  const again = limits.take("apiRequests", ALICE);
  assert.equal(again.ok, true);
  // A pool refusal must not leave the client counted either.
  const bob = limits.take("apiRequests", BOB);
  assert.deepEqual(limits.take("apiRequests", CAROL), { ok: false, reason: "busy" });
  assert.equal(limits.trackedClients(), 2);
  again.release();
  bob.release();
  for (let i = 0; i < 500; i += 1) limits.take("upgrades", `198.51.100.${i % 250}`).release();
  assert.equal(limits.trackedClients(), 0);
  assert.deepEqual([limits.inFlight("apiRequests"), limits.inFlight("upgrades")], [0, 0]);
});

// --- through the proxy ---

test("a client past its cap is answered 429 by the proxy and never reaches the API; other clients and static files are served", async () => {
  await withServe({ perClient: 2, apiRequests: 10, upgrades: 10 }, async (ctx) => {
    const { api, port } = ctx;
    const held = [request(ctx, ALICE), request(ctx, ALICE)];
    await until(() => api.state.requests.length === 2, "both requests to reach the API");
    const refused = await request(ctx, ALICE).done;
    assert.equal(refused.status, 429);
    assert.equal(refused.headers["retry-after"], "1");
    assert.equal(refused.headers.connection, "close");
    assert.equal(refused.headers["x-content-type-options"], "nosniff", "with the proxy's security headers");
    assert.equal(api.state.requests.length, 2, "the API never saw it");
    // Entries a client writes to the left of tailscaled's are not a way to become someone else.
    assert.equal((await request(ctx, ALICE, { forwarded: `${CAROL}, ${ALICE}` }).done).status, 429);

    const other = request(ctx, BOB);
    await until(() => api.state.requests.length === 3, "another client's request to reach the API");
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200, "the client itself is still served");
    api.answer();
    assert.deepEqual((await Promise.all([...held, other].map((r) => r.done))).map((r) => r.status), [200, 200, 200]);

    await until(() => api.state.requests.length === 0, "the API to finish");
    const after = request(ctx, ALICE);
    await until(() => api.state.requests.length === 1, "the client's next request to reach the API");
    api.answer();
    assert.equal((await after.done).status, 200, "an answered request frees its place");
  });
});

test("with the request pool full the proxy answers 503 with Retry-After and opens nothing more on the API", async () => {
  await withServe({ perClient: 2, apiRequests: 3, upgrades: 10 }, async (ctx) => {
    const { api } = ctx;
    const held = [request(ctx, ALICE), request(ctx, ALICE), request(ctx, BOB)];
    await until(() => api.state.requests.length === 3, "three requests to reach the API");
    const refused = await request(ctx, CAROL).done;
    assert.equal(refused.status, 503);
    assert.equal(refused.headers["retry-after"], "1");
    assert.equal(refused.headers.connection, "close");
    // Presence has its own pool: slow requests cannot shut it out.
    const presence = await upgrade(ctx, CAROL);
    assert.equal(presence.status, 101);
    assert.equal(api.state.requests.length, 3);
    api.answer();
    await Promise.all(held.map((r) => r.done));
    assert.equal(api.state.peak, 4, "three requests and one presence socket, never more");
  });
});

test("a client that goes away frees its place and ends the upstream request, complete or not", async () => {
  await withServe({ perClient: 1, apiRequests: 10, upgrades: 10 }, async (ctx) => {
    const { api } = ctx;
    const first = request(ctx, ALICE);
    await until(() => api.state.requests.length === 1, "the request to reach the API");
    assert.equal((await request(ctx, ALICE).done).status, 429);
    first.abort();
    await until(() => api.state.requests.length === 0, "the upstream request to end with its client");
    const next = request(ctx, ALICE);
    await until(() => api.state.requests.length === 1, "the next request to reach the API");
    api.answer();
    assert.equal((await next.done).status, 200);
  });
});

test("a request with no client address tailscaled wrote is counted under the loopback address, one shared budget", async () => {
  await withServe({ perClient: 1, apiRequests: 10, upgrades: 10 }, async (ctx) => {
    const { api } = ctx;
    const first = request(ctx, null);
    await until(() => api.state.requests.length === 1, "the request to reach the API");
    assert.equal((await request(ctx, null).done).status, 429);
    assert.equal((await request(ctx, null, { forwarded: "not-an-address" }).done).status, 429);
    api.answer();
    assert.equal((await first.done).status, 200);
  });
});

test("presence upgrades are capped per client and in all; a refused one gets a status line and a closed socket, and never reaches the API", async () => {
  await withServe({ perClient: 2, apiRequests: 10, upgrades: 3 }, async (ctx) => {
    const { api } = ctx;
    const first = await upgrade(ctx, ALICE);
    const second = await upgrade(ctx, ALICE);
    assert.deepEqual([first.status, second.status], [101, 101]);
    const refused = await upgrade(ctx, ALICE);
    assert.equal(refused.status, 429);
    assert.match(refused.head, /\r\nretry-after: 1\r\n/i);
    assert.match(refused.head, /\r\nconnection: close\r\n/i);
    await untilClosed(refused.socket);
    // The per-client cap is one budget: sockets held leave no room for requests either.
    assert.equal((await request(ctx, ALICE).done).status, 429);

    const third = await upgrade(ctx, BOB);
    assert.equal(third.status, 101);
    const full = await upgrade(ctx, CAROL);
    assert.equal(full.status, 503);
    await untilClosed(full.socket);
    assert.equal(api.state.upgrades.length, 3, "the API holds the three admitted sockets only");

    first.socket.destroy();
    await until(() => api.state.upgrades.length === 2, "the closed socket to close upstream");
    const again = await upgrade(ctx, ALICE);
    assert.equal(again.status, 101, "a closed presence socket frees its place");
    assert.equal(api.state.peak, 3);
  });
});

test("an upgrade the proxy drops (not /presence) holds no place", async () => {
  await withServe({ perClient: 1, apiRequests: 10, upgrades: 10 }, async (ctx) => {
    const { port, sockets } = ctx;
    const stray = net.connect(port, "127.0.0.1", () => stray.write(`GET /other HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nX-Forwarded-For: ${ALICE}\r\n\r\n`));
    sockets.add(stray);
    stray.on("error", () => {});
    await untilClosed(stray);
    assert.equal((await upgrade(ctx, ALICE)).status, 101);
  });
});

test("install.sh requires the limits module in the checkout it deploys", () => {
  const install = readFileSync(new URL("../../scripts/deploy/install.sh", import.meta.url), "utf8");
  assert.match(install, /scripts\/deploy\/proxy-limits\.mjs/);
});

// --- an answer that comes before the request has finished ---

test("an early answer to an unfinished request does not leave its API connection behind: with both limits at 1 the API never holds a second", async () => {
  await withServe({ perClient: 1, apiRequests: 1, upgrades: 1 }, async (ctx) => {
    const { api } = ctx;
    const rounds = 4;
    for (let round = 1; round <= rounds; round += 1) {
      // The place comes back a moment after the answer is on the wire, so the next round may be told to retry once.
      let answer = await unfinished(ctx, ALICE, "/api/early");
      const deadline = Date.now() + PATIENCE_MS;
      while (answer.status === 429 && Date.now() < deadline) answer = await unfinished(ctx, ALICE, "/api/early");
      assert.equal(answer.status, 404, `round ${round}: the API's early answer reaches the client`);
      assert.equal(api.state.early, round, "each round reached the API once");
      // The client still owes 99 bytes and keeps its connection: the API side must be let go all the same.
      await until(() => api.state.connections.size <= 1, `the API connection of round ${round} to be let go (${api.state.connections.size} open)`);
    }
    assert.ok(api.state.connections.size <= 1, `${api.state.connections.size} API connections open for one client with every limit at 1`);

    // No place leaked: the same client is served again, on one API connection.
    const next = request(ctx, ALICE);
    await until(() => api.state.requests.length === 1, "a complete request to reach the API after the early answers");
    assert.equal(api.state.connections.size, 1);
    api.answer();
    assert.equal((await next.done).status, 200);
  });
});

test("a burst of unfinished requests from one client gets one early answer through at a time, and no API connection outlives it", async () => {
  await withServe({ perClient: 1, apiRequests: 1, upgrades: 1 }, async (ctx) => {
    const { api } = ctx;
    const outcomes = await Promise.all(Array.from({ length: 12 }, () => unfinished(ctx, ALICE, "/api/early")));
    const statuses = outcomes.map((o) => o.status);
    assert.ok(statuses.includes(404), "one got through");
    assert.ok(statuses.every((status) => status === 404 || status === 429), `only the API's answer or the proxy's refusal: ${statuses}`);
    assert.equal(api.state.early, statuses.filter((status) => status === 404).length, "the API saw exactly the ones it answered");
    await until(() => api.state.connections.size <= 1, `the API connections to be let go (${api.state.connections.size} open)`);
  });
});

test("answered requests reuse the proxy's kept-alive API connections, and many in a row never open more than the request limit", async () => {
  await withServe({ perClient: 2, apiRequests: 2, upgrades: 1 }, async (ctx) => {
    const { api } = ctx;
    let most = 0;
    api.server.on("connection", () => { most = Math.max(most, api.state.connections.size); });
    for (let round = 0; round < 5; round += 1) {
      const pair = [request(ctx, ALICE), request(ctx, BOB)];
      await until(() => api.state.requests.length === 2, "both requests to reach the API");
      api.answer();
      assert.deepEqual((await Promise.all(pair.map((r) => r.done))).map((r) => r.status), [200, 200]);
      await until(() => api.state.requests.length === 0, "the API to finish");
    }
    assert.ok(most <= 2, `the API saw ${most} connections open at once with a request limit of 2`);
  });
});

test("the proxy's source holds the place until the upstream request closes, and bounds its API sockets with its own agent", () => {
  const source = readFileSync(new URL("../../scripts/deploy/serve.mjs", import.meta.url), "utf8");
  const proxyApi = source.slice(source.indexOf("function proxyApi("), source.indexOf("function proxyUpgrade("));
  assert.match(proxyApi, /upstream\.on\("close", place\.release\)/);
  assert.equal(proxyApi.match(/place\.release/g).length, 2, "released from the upstream's close, and where opening it throws; nowhere else");
  assert.match(source, /new http\.Agent\(\{[^}]*maxSockets: limits\.capacity\("apiRequests"\)/s);
});
