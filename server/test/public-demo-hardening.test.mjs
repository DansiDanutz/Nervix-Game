/**
 * Public demo hardening (review round 2): a malformed request URL cannot crash
 * the API, presence caps sockets per address and evicts sockets that never
 * join, auth fails closed when the client address is unknown, the per-email
 * verify limiter only sees valid emails, limiter tables evict least recently
 * used keys, and public account ids are not derived from the email.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import WebSocket from "ws";

import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { attachPresence } from "../src/presence.mjs";
import { createClientLimiter, MAX_TRACKED_CLIENTS } from "../src/client-limiter.mjs";
import { createSessionRoutes, AUTH_RATES } from "../src/routes/session.mjs";
import { isValidEmail, MAX_EMAIL_LENGTH } from "../src/auth.mjs";
import { PUBLIC_DEMO_PRESENCE } from "../src/public-demo.mjs";
import { AccessError } from "../src/entitlement.mjs";
import { createFakeClock } from "./helpers/fakeClock.mjs";
import { closed, join, open, settle, withPresence as withPresenceOn } from "./helpers/presenceClient.mjs";

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const close = (server) => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); });

function rawRequest(port, head) {
  return new Promise((done, fail) => {
    const socket = net.connect(port, "127.0.0.1", () => socket.write(head));
    let data = "";
    socket.on("data", (c) => { data += c; });
    socket.on("end", () => done(Number(data.split(" ")[1])));
    socket.on("error", fail);
  });
}

// ---------- dispatch: a bad URL is a 4xx, never an unhandled rejection ----------

test("a request for '//' or with a malformed Host header gets a 4xx and the handler never rejects", async () => {
  const routes = { "GET /health": async () => ({ ok: true }) };
  const handler = createRequestHandler(routes);
  const rejections = [];
  const server = http.createServer((req, res) => handler(req, res).catch((error) => {
    rejections.push(error);
    res.destroy();
  }));
  const port = await listen(server);
  try {
    const slashes = await rawRequest(port, "GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    const badHost = await rawRequest(port, "GET /health HTTP/1.1\r\nHost: a b\r\nConnection: close\r\n\r\n");
    const healthy = await rawRequest(port, "GET /health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    assert.deepEqual(rejections, []);
    assert.ok(slashes >= 400 && slashes < 500, `'//' answered ${slashes}`);
    assert.equal(badHost, 200, "the Host header plays no part in routing");
    assert.equal(healthy, 200);
  } finally {
    await close(server);
  }
});

test("the API logs, rather than exits on, an unhandled rejection", () => {
  const source = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(source, /process\.on\("unhandledRejection"/);
});

// ---------- presence: per-address cap and join deadline ----------

const withPresence = (options, fn) => withPresenceOn(attachPresence, options, fn);
const openFrom = (url, address) => new Promise((resolve, reject) => {
  const ws = new WebSocket(url, { headers: { "x-forwarded-for": address } });
  ws.once("open", () => resolve(ws));
  ws.once("error", reject);
});

test("the public demo turns on a per-address socket cap and a join deadline", () => {
  assert.ok(PUBLIC_DEMO_PRESENCE.maxPerAddress >= 2 && PUBLIC_DEMO_PRESENCE.maxPerAddress <= 16);
  assert.ok(PUBLIC_DEMO_PRESENCE.joinDeadlineMs > 0 && PUBLIC_DEMO_PRESENCE.joinDeadlineMs <= 30_000);
  const source = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(source, /PUBLIC_DEMO_PRESENCE/);
});

test("presence refuses sockets past the per-address cap; other addresses are unaffected", withPresence({ maxPerAddress: 2 }, async (url) => {
  const a = await openFrom(url, "203.0.113.1");
  const b = await openFrom(url, "203.0.113.1");
  const c = await openFrom(url, "203.0.113.1");
  assert.equal(await closed(c), 1013, "third socket from one address");
  const other = await openFrom(url, "203.0.113.2");
  assert.equal((await join(other)).players.length, 1);
  a.close();
  await closed(a);
  await settle(50);
  const again = await openFrom(url, "203.0.113.1");
  assert.equal((await join(again)).players.length, 2, "a freed slot can be used again");
  for (const ws of [b, other, again]) ws.close();
}));

test("a socket that never joins is closed after the join deadline; a joined one stays", async () => {
  const clock = createFakeClock();
  await withPresence({ joinDeadlineMs: 1000, heartbeatMs: 0, clock }, async (url) => {
    const idle = await open(url);
    const player = await open(url);
    await join(player);
    const idleClosed = closed(idle);
    clock.advance(2100);
    assert.equal(await idleClosed, 1008);
    await settle(50);
    assert.equal(player.readyState, WebSocket.OPEN);
    player.close();
  })();
});

// ---------- limiter tables ----------

test("a full limiter table evicts the least recently used key instead of resetting everyone", () => {
  const limit = createClientLimiter({ burst: 1, perSecond: 0 }, () => 0);
  limit("victim");
  for (let i = 0; i < MAX_TRACKED_CLIENTS - 2; i += 1) limit(`k${i}`);
  assert.throws(() => limit("victim"), (e) => e instanceof AccessError && e.code === "cap_reached");
  limit("new-1");
  limit("new-2");
  assert.throws(() => limit("victim"), AccessError, "a recently used key survives the table filling up");
});

// ---------- auth routes ----------

function fakeStore() {
  const users = new Map();
  const codes = [];
  return {
    users, codes,
    async findUserByEmail(email) { return [...users.values()].find((u) => u.email === email) ?? null; },
    async createUser({ id, email, displayName }) { users.set(id, { id, email, displayName, role: "player" }); },
    async createCode(record) { codes.push({ id: codes.length + 1, ...record }); },
    async latestCode(email) { return [...codes].reverse().find((c) => c.email === email) ?? null; },
  };
}
const NO_EMAIL = Object.freeze({ available: false, send: async () => false });
const demoRoutes = (store) => createSessionRoutes({ db: { store, email: NO_EMAIL }, publicDemo: true, clock: { now: () => 0 } });
const from = (remoteAddress, xff) => ({ req: { socket: { remoteAddress }, headers: xff ? { "x-forwarded-for": xff } : {} }, res: { setHeader() {} } });

test("in public demo mode sign-in fails closed when the client address is unknown (loopback, no X-Forwarded-For)", async () => {
  const routes = demoRoutes(fakeStore());
  for (const key of ["POST /auth/signup", "POST /auth/login", "POST /auth/verify"]) {
    await assert.rejects(routes[key]({ email: "a@example.com", code: "1" }, from("127.0.0.1")), (e) => e instanceof AccessError && e.code === "client_unattributed", key);
  }
  assert.ok((await routes["POST /auth/signup"]({ email: "a@example.com" }, from("127.0.0.1", "203.0.113.9"))).devCode, "attributed by the proxy");
});

test("emails are capped at 254 characters", () => {
  assert.equal(MAX_EMAIL_LENGTH, 254);
  assert.equal(isValidEmail(`${"a".repeat(240)}@example.com`), true);
  assert.equal(isValidEmail(`${"a".repeat(250)}@example.com`), false);
});

test("an invalid or oversized email never reaches the per-email verify limiter", async () => {
  const routes = demoRoutes(fakeStore());
  for (const email of [`${"x".repeat(300)}@example.com`, "not-an-email"]) {
    for (let i = 0; i < AUTH_RATES.verifyPerEmail.burst + 2; i += 1) {
      assert.deepEqual(await routes["POST /auth/verify"]({ email, code: "000000" }, from(`198.51.100.${i}`)), { error: "invalid_email" }, email.slice(0, 20));
    }
  }
});

test("public account ids are random, not derived from the email", async () => {
  const one = await demoRoutes(fakeStore())["POST /auth/signup"]({ email: "same@example.com" }, from("203.0.113.1"));
  const two = await demoRoutes(fakeStore())["POST /auth/signup"]({ email: "same@example.com" }, from("203.0.113.1"));
  assert.match(one.userId, /^usr_pub_[0-9a-f]{16}$/);
  assert.notEqual(one.userId, two.userId);
  const hashed = createHash("sha256").update("same@example.com").digest("hex").slice(0, 16);
  assert.notEqual(one.userId, `usr_pub_${hashed}`);
});
