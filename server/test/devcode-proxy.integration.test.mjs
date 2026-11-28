/**
 * R1 (H2/C1 through the dev proxy): the Vite /api proxy runs with
 * changeOrigin:true (Host becomes 127.0.0.1:<api>, so the 421 Host guard
 * passes) and xfwd:true (it appends the address it saw to X-Forwarded-For).
 * On a loopback devCode server, a client that reached such a proxy from
 * another machine must get neither a sign-in code nor the demo settle routes,
 * even without an Origin header (curl) and with a published fixture session.
 * The same proxy used from this machine keeps working.
 *
 * The proxy below reproduces http-proxy's changeOrigin + xfwd header
 * handling. The test cannot open a real LAN socket on loopback, so the remote
 * case overrides the address the proxy reports seeing, which is what that
 * proxy would write for a LAN client.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import pg from "pg";

import { applySliceFixtures, SESSIONS, SUBSCRIBERS } from "../seed/slice-fixtures.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { startServer } from "./helpers/server.mjs";

const PORT_SLOT = 22;
const LAN_CLIENT = "192.168.1.20";
const FIXTURE_ADMIN_EMAIL = "usr_admin_fixture@fixture.nervix.invalid";
const available = pgAvailable();

let db;
let pool;
let server;

/** http-proxy semantics: changeOrigin rewrites Host to the target; xfwd appends the seen address. */
function startProxy(target, seenAddress) {
  const proxy = http.createServer((req, res) => {
    const seen = seenAddress ?? req.socket.remoteAddress;
    const prior = req.headers["x-forwarded-for"];
    const headers = {
      ...req.headers,
      host: target.host,
      "x-forwarded-for": prior ? `${prior},${seen}` : seen,
      "x-forwarded-port": String(req.socket.localPort),
      "x-forwarded-proto": "http",
      "x-forwarded-host": req.headers.host,
    };
    const upstream = http.request({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers }, (reply) => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    upstream.on("error", () => { res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  return new Promise((resolve) => proxy.listen(0, "127.0.0.1", () => resolve({
    base: `http://127.0.0.1:${proxy.address().port}`,
    close: () => new Promise((done) => proxy.close(done)),
  })));
}

async function post(base, path, body, headers = {}) {
  const res = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_r1" });
  pool = new pg.Pool({ connectionString: db.url });
  await applySliceFixtures(pool);
  server = await startServer({ port: await pickTestPort(PORT_SLOT), env: { DATABASE_URL: db.url, NERVIX_WORLD_TEST_SUBSCRIBER: SUBSCRIBERS.join(",") } });
});

test.after(async () => {
  server?.stop();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

it("a remote client through the dev proxy gets no devCode, even without an Origin", async () => {
  const proxy = await startProxy(new URL(server.base), LAN_CLIENT);
  try {
    for (const extra of [{}, { "x-forwarded-for": "127.0.0.1" }]) {
      const r = await post(proxy.base, "/auth/login", { email: FIXTURE_ADMIN_EMAIL }, extra);
      assert.equal(r.status, 403, JSON.stringify(extra));
      assert.equal(r.body.error, "devcode_local_only", JSON.stringify(extra));
      assert.equal(r.body.devCode, undefined);
    }
  } finally {
    await proxy.close();
  }
});

it("a remote client through the dev proxy cannot settle an order with a fixture session", async () => {
  const proxy = await startProxy(new URL(server.base), LAN_CLIENT);
  try {
    const auth = { authorization: `Bearer ${SESSIONS.visitor}` };
    for (const route of ["events", "fulfil", "refund"]) {
      const r = await post(proxy.base, `/orders/ord_any/${route}`, { eventId: "e1", type: "payment_succeeded", reason: "x" }, auth);
      assert.equal(r.body.error, "demo_only", route);
    }
  } finally {
    await proxy.close();
  }
});

it("the same proxy used from this machine still serves devCode sign-in and the demo routes", async () => {
  const proxy = await startProxy(new URL(server.base), null);
  try {
    const login = await post(proxy.base, "/auth/login", { email: FIXTURE_ADMIN_EMAIL }, { origin: "http://localhost:5173" });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    assert.match(login.body.devCode, /^\d{6}$/);
    const events = await post(proxy.base, "/orders/ord_missing/events", { eventId: "e1", type: "payment_succeeded" }, { authorization: `Bearer ${SESSIONS.visitor}` });
    assert.notEqual(events.body.error, "demo_only");
  } finally {
    await proxy.close();
  }
});
