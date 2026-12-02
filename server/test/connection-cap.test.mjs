/**
 * The API server bounds how many connections are open at once (T30): in
 * total, upgraded presence sockets included, and per remote address.
 *
 * The request deadlines (api-server.test.mjs) bound how long one connection
 * may take to send a request; without these caps nothing bounded how many
 * connections do so at the same time.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import WebSocket from "ws";

import { createApiServer } from "../src/api-server.mjs";
import {
  CONNECTION_DEFAULTS, ConnectionConfigError, MIN_HTTP_HEADROOM, REFUSAL_LOG_INTERVAL_MS, createConnectionGate, createRefusalLog,
  loadConnectionConfig,
} from "../src/connection-cap.mjs";
import { DEFAULT_MAX_CONNECTIONS as PRESENCE_DEFAULT_MAX_CONNECTIONS } from "../src/presence-config.mjs";
import { attachPresence } from "../src/presence.mjs";
import { join, open } from "./helpers/presenceClient.mjs";

const PATIENCE_MS = 3000;
/** Counts 127.0.0.1 like any other address: the tests have no second address to connect from. */
const NO_EXEMPTION = () => false;
const handler = (req, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));

/** Every raw client socket a test opened, so a failed test leaves none behind. */
const clients = new Set();
function connect(port, onConnect) {
  const socket = net.connect(port, "127.0.0.1", onConnect);
  clients.add(socket);
  socket.on("error", () => {});
  socket.once("close", () => clients.delete(socket));
  return socket;
}

async function withServer(options, fn) {
  const server = createApiServer(handler, options);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    await fn(server.address().port, server);
  } finally {
    for (const socket of clients) socket.destroy();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

const untilEvent = (emitter, event) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no "${event}" within ${PATIENCE_MS} ms`)), PATIENCE_MS);
  emitter.once(event, (...args) => (clearTimeout(timer), resolve(args)));
});

/** How many connections the server holds open, as it counts them itself. */
const openOn = (server) => new Promise((resolve, reject) => server.getConnections((error, count) => (error ? reject(error) : resolve(count))));

async function until(check, what) {
  const deadline = Date.now() + PATIENCE_MS;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** A connection that sends nothing, held open until `close()`; resolved once the server has it. */
async function hold(port, server) {
  const before = await openOn(server);
  const socket = connect(port);
  await untilEvent(socket, "connect");
  await until(async () => (await openOn(server)) > before, "the server to accept the connection");
  return Object.freeze({
    socket,
    close: async () => {
      const held = await openOn(server);
      socket.destroy();
      await until(async () => (await openOn(server)) < held, "the server to see the connection close");
    },
  });
}

/** One GET on its own connection: the status, or "refused" when the server closed the connection without a byte. */
function get(port) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, () => socket.write("GET /x HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
    let received = "";
    const timer = setTimeout(() => (socket.destroy(), reject(new Error(`no answer and no close within ${PATIENCE_MS} ms`))), PATIENCE_MS);
    socket.on("data", (chunk) => (received += chunk));
    socket.on("close", () => {
      clearTimeout(timer);
      resolve(received === "" ? "refused" : Number(received.split(" ")[1]));
    });
  });
}

/** A stand-in for a net.Socket from `remoteAddress`: destroy() closes it, as the real one does. */
function fakeSocket(remoteAddress) {
  const socket = new EventEmitter();
  return Object.assign(socket, {
    remoteAddress,
    destroyed: false,
    destroy() {
      if (socket.destroyed) return;
      socket.destroyed = true;
      socket.emit("close");
    },
  });
}

// --- configuration ---

test("the defaults: 1024 connections in all, 64 per address, and room for every presence socket plus HTTP", () => {
  assert.deepEqual(CONNECTION_DEFAULTS, { maxConnections: 1024, maxPerAddress: 64 });
  assert.ok(Object.isFrozen(CONNECTION_DEFAULTS));
  const config = loadConnectionConfig({});
  assert.deepEqual(config, CONNECTION_DEFAULTS);
  assert.ok(Object.isFrozen(config));
  assert.ok(CONNECTION_DEFAULTS.maxConnections >= PRESENCE_DEFAULT_MAX_CONNECTIONS + MIN_HTTP_HEADROOM);
  assert.ok(CONNECTION_DEFAULTS.maxPerAddress < CONNECTION_DEFAULTS.maxConnections, "one address cannot take every connection");
});

test("each cap can be overridden by its environment variable", () => {
  const config = loadConnectionConfig({ NERVIX_API_MAX_CONNECTIONS: "5000", NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS: " 200 " });
  assert.deepEqual(config, { maxConnections: 5000, maxPerAddress: 200 });
  assert.deepEqual(loadConnectionConfig({ NERVIX_API_MAX_CONNECTIONS: "" }), CONNECTION_DEFAULTS, "an empty value is unset");
});

test("an invalid override stops the server, naming the variable but never its value", () => {
  const invalid = [
    ["NERVIX_API_MAX_CONNECTIONS", "many"], ["NERVIX_API_MAX_CONNECTIONS", "0"], ["NERVIX_API_MAX_CONNECTIONS", "-5"],
    ["NERVIX_API_MAX_CONNECTIONS", "1e3"], ["NERVIX_API_MAX_CONNECTIONS", "2000.5"], ["NERVIX_API_MAX_CONNECTIONS", "70000"],
    ["NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS", "x9"], ["NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS", "0"],
    ["NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS", "-1"], ["NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS", "Infinity"],
  ];
  for (const [name, value] of invalid) {
    assert.throws(() => loadConnectionConfig({ [name]: value }), (e) => e instanceof ConnectionConfigError && e.message.includes(name) && !e.message.includes(`=${value}`), `${name}=${value}`);
  }
  assert.throws(() => loadConnectionConfig({ NERVIX_API_MAX_CONNECTIONS: "0", NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS: "0" }), /MAX_CONNECTIONS .*MAX_CONNECTIONS_PER_ADDRESS/);
});

test("the total must leave HTTP room beside every presence socket, which ride the same server", () => {
  // The default total against the default presence cap is fine; a presence cap raised past it is not.
  assert.throws(() => loadConnectionConfig({ PRESENCE_MAX_CONNECTIONS: "2000" }), (e) => e instanceof ConnectionConfigError && /NERVIX_API_MAX_CONNECTIONS/.test(e.message) && /PRESENCE_MAX_CONNECTIONS/.test(e.message));
  assert.throws(() => loadConnectionConfig({ NERVIX_API_MAX_CONNECTIONS: String(PRESENCE_DEFAULT_MAX_CONNECTIONS + MIN_HTTP_HEADROOM - 1) }), ConnectionConfigError);
  assert.equal(loadConnectionConfig({ NERVIX_API_MAX_CONNECTIONS: String(PRESENCE_DEFAULT_MAX_CONNECTIONS + MIN_HTTP_HEADROOM) }).maxConnections, PRESENCE_DEFAULT_MAX_CONNECTIONS + MIN_HTTP_HEADROOM);
  assert.equal(loadConnectionConfig({ PRESENCE_MAX_CONNECTIONS: "2000", NERVIX_API_MAX_CONNECTIONS: "4000" }).maxConnections, 4000);
  assert.equal(loadConnectionConfig({ PRESENCE_MAX_CONNECTIONS: "10", NERVIX_API_MAX_CONNECTIONS: String(10 + MIN_HTTP_HEADROOM) }).maxConnections, 10 + MIN_HTTP_HEADROOM);
});

test("the server entry point validates the caps at startup and hands them to createApiServer", () => {
  const entry = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(entry, /connections = loadConnectionConfig\(process\.env\)/);
  assert.match(entry, /createApiServer\(createRequestHandler\([^;]*\), \{ \.\.\.connections \}\)/s);
});

// --- the per-address gate, on stand-in sockets (addresses a test cannot connect from) ---

test("the gate admits up to the cap per address, destroys the next, and counts each address on its own", () => {
  const gate = createConnectionGate({ maxPerAddress: 2 });
  const a = [fakeSocket("203.0.113.7"), fakeSocket("203.0.113.7"), fakeSocket("203.0.113.7")];
  const b = fakeSocket("203.0.113.8");
  for (const socket of [...a, b]) gate.onConnection(socket);
  assert.deepEqual(a.map((s) => s.destroyed), [false, false, true]);
  assert.equal(b.destroyed, false, "another address is not affected");
  assert.equal(gate.trackedAddresses(), 2);
});

test("a closed connection frees its place, a refused one never held one, and no address is kept once its connections are gone", () => {
  const gate = createConnectionGate({ maxPerAddress: 2 });
  const [first, second, refused] = [fakeSocket("203.0.113.7"), fakeSocket("203.0.113.7"), fakeSocket("203.0.113.7")];
  for (const socket of [first, second, refused]) gate.onConnection(socket);
  assert.equal(refused.destroyed, true);
  // The refused socket's own close must not free a place it never held.
  const stillRefused = fakeSocket("203.0.113.7");
  gate.onConnection(stillRefused);
  assert.equal(stillRefused.destroyed, true);

  first.destroy();
  const next = fakeSocket("203.0.113.7");
  gate.onConnection(next);
  assert.equal(next.destroyed, false, "one place came back");
  const over = fakeSocket("203.0.113.7");
  gate.onConnection(over);
  assert.equal(over.destroyed, true, "and only one");

  for (const socket of [second, next]) socket.destroy();
  first.emit("close"); // a repeated close frees nothing twice
  assert.equal(gate.trackedAddresses(), 0, "nothing is kept for an address with no open connection");
  for (let i = 0; i < 500; i += 1) {
    const socket = fakeSocket(`198.51.100.${i % 250}`);
    gate.onConnection(socket);
    socket.destroy();
  }
  assert.equal(gate.trackedAddresses(), 0);
});

test("loopback is not counted: behind the local proxy every client arrives from it", () => {
  const gate = createConnectionGate({ maxPerAddress: 1 });
  const sockets = ["127.0.0.1", "127.0.0.1", "::1", "::1", "::ffff:127.0.0.1", "::ffff:127.0.0.1"].map(fakeSocket);
  for (const socket of sockets) gate.onConnection(socket);
  assert.deepEqual(sockets.map((s) => s.destroyed), [false, false, false, false, false, false]);
  assert.equal(gate.trackedAddresses(), 0);
  // An address a remote client could only claim in a header is never consulted: the gate sees the socket alone.
  const remote = [fakeSocket("203.0.113.7"), fakeSocket("203.0.113.7")];
  for (const socket of remote) gate.onConnection(socket);
  assert.deepEqual(remote.map((s) => s.destroyed), [false, true]);
});

test("a connection whose address is already gone is counted under one shared key, not let through", () => {
  const gate = createConnectionGate({ maxPerAddress: 1 });
  const sockets = [fakeSocket(undefined), fakeSocket(undefined)];
  for (const socket of sockets) gate.onConnection(socket);
  assert.deepEqual(sockets.map((s) => s.destroyed), [false, true]);
});

// --- on the real server ---

test("createApiServer applies the default caps, and options override them", () => {
  const server = createApiServer(() => {});
  assert.equal(server.maxConnections, CONNECTION_DEFAULTS.maxConnections);
  assert.equal(createApiServer(() => {}, { maxConnections: 7 }).maxConnections, 7);
});

test("past the per-address cap a connection is closed without an answer; those inside it are served; a closed one frees its place", async () => {
  await withServer({ maxPerAddress: 2, exemptAddress: NO_EXEMPTION }, async (port, server) => {
    const first = await hold(port, server);
    assert.equal(await get(port), 200, "the second connection is inside the cap");
    await until(async () => (await openOn(server)) === 1, "the served connection to close");
    const second = await hold(port, server);
    assert.equal(await get(port), "refused");
    assert.equal(await get(port), "refused", "and stays refused while both are held");
    await first.close();
    assert.equal(await get(port), 200, "a place came back");
    await until(async () => (await openOn(server)) === 1, "the served connection to close");
    await second.close();
    assert.equal(await openOn(server), 0);
  });
});

test("a kept-alive connection is one connection however many requests it carries", async () => {
  await withServer({ maxPerAddress: 1, exemptAddress: NO_EXEMPTION }, async (port, server) => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const request = () => new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port, path: "/x", agent }, (res) => {
        const { localPort } = res.socket;
        res.resume();
        res.on("end", () => resolve({ status: res.statusCode, localPort }));
      }).on("error", reject);
    });
    try {
      const answers = [];
      for (let i = 0; i < 5; i += 1) answers.push(await request());
      assert.deepEqual(answers.map((a) => a.status), [200, 200, 200, 200, 200]);
      assert.equal(new Set(answers.map((a) => a.localPort)).size, 1, "all five on the one connection");
      assert.equal(await openOn(server), 1);
      assert.equal(await get(port), "refused", "the kept-alive connection still holds the address's one place");
    } finally {
      agent.destroy();
    }
  });
});

test("by default 127.0.0.1 is exempt from the per-address cap: many parallel local connections are all served", async () => {
  await withServer({ maxPerAddress: 2 }, async (port, server) => {
    const held = [];
    for (let i = 0; i < 6; i += 1) held.push(await hold(port, server));
    assert.deepEqual(await Promise.all(Array.from({ length: 20 }, () => get(port))), Array(20).fill(200));
    for (const connection of held) await connection.close();
  });
});

test("past the total cap a connection is closed without an answer, loopback included, and a closed one frees its place", async () => {
  await withServer({ maxConnections: 2 }, async (port, server) => {
    const first = await hold(port, server);
    const second = await hold(port, server);
    assert.equal(await get(port), "refused");
    await first.close();
    assert.equal(await get(port), 200);
    await until(async () => (await openOn(server)) === 1, "the served connection to close");
    await second.close();
  });
});

test("an upgraded presence socket still counts toward the total and per-address caps, and frees its place when it closes", async () => {
  await withServer({ maxConnections: 3, maxPerAddress: 2, exemptAddress: NO_EXEMPTION }, async (port, server) => {
    const presence = attachPresence(server, { onError: () => {}, tickMs: 20 });
    const url = `ws://127.0.0.1:${port}/presence`;
    try {
      const walker = await open(url);
      await join(walker);
      const watcher = await open(url);
      await join(watcher);
      assert.equal(await openOn(server), 2, "both upgraded sockets are still the server's connections");
      assert.equal(await get(port), "refused", "the address's two places are held by its presence sockets");
      assert.deepEqual([walker.readyState, watcher.readyState], [WebSocket.OPEN, WebSocket.OPEN], "which are not disturbed");
      const closed = untilEvent(watcher, "close");
      watcher.close();
      await closed;
      await until(async () => (await openOn(server)) === 1, "the server to see the presence socket close");
      assert.equal(await get(port), 200);
    } finally {
      for (const client of presence.clients) client.terminate();
    }
  });
});

// --- refused connections are counted, and logged at a bounded rate ---

test("the gate reports each connection it refuses, and only those", () => {
  const refused = [];
  const gate = createConnectionGate({ maxPerAddress: 1, onRefused: (kind) => refused.push(kind) });
  for (const address of ["203.0.113.7", "203.0.113.8", "127.0.0.1", "127.0.0.1"]) gate.onConnection(fakeSocket(address));
  assert.deepEqual(refused, []);
  gate.onConnection(fakeSocket("203.0.113.7"));
  gate.onConnection(fakeSocket("203.0.113.7"));
  assert.deepEqual(refused, ["address", "address"]);
});

test("refusals are logged at once, then at most one line a minute however many there are, with counts and no address", () => {
  assert.equal(REFUSAL_LOG_INTERVAL_MS, 60_000);
  let clock = 1_000_000;
  const lines = [];
  const log = createRefusalLog({ now: () => clock, log: (line) => lines.push(line) });
  log.note("address");
  assert.deepEqual(lines, ["connections refused since the last report: 0 past the total cap, 1 past the per-address cap"]);
  for (let i = 0; i < 10_000; i += 1) log.note(i % 4 === 0 ? "total" : "address");
  clock += REFUSAL_LOG_INTERVAL_MS - 1;
  log.note("total");
  assert.equal(lines.length, 1, "a flood writes nothing more inside the minute");
  clock += 1;
  log.note("total");
  assert.deepEqual(lines.slice(1), ["connections refused since the last report: 2502 past the total cap, 7500 past the per-address cap"]);
  clock += REFUSAL_LOG_INTERVAL_MS * 10;
  assert.equal(lines.length, 2, "nothing is written while nothing is refused");
  log.note("address");
  assert.equal(lines[2], "connections refused since the last report: 0 past the total cap, 1 past the per-address cap");
  assert.deepEqual(log.counts(), { total: 2502, address: 7502 }, "the running totals since startup");
  assert.throws(() => log.note("other"), /unknown refusal/);
  for (const line of lines) assert.doesNotMatch(line, /\d+\.\d+\.\d+\.\d+|::/, "no address in the log");
});

test("the server reports a connection refused by either cap", async () => {
  const refused = [];
  await withServer({ maxConnections: 3, maxPerAddress: 1, exemptAddress: NO_EXEMPTION, onRefused: (kind) => refused.push(kind) }, async (port, server) => {
    const first = await hold(port, server);
    assert.equal(await get(port), "refused");
    assert.deepEqual(refused, ["address"]);
    await first.close();
  });
  refused.length = 0;
  await withServer({ maxConnections: 1, onRefused: (kind) => refused.push(kind) }, async (port, server) => {
    const first = await hold(port, server);
    assert.equal(await get(port), "refused");
    assert.deepEqual(refused, ["total"]);
    await first.close();
  });
});
