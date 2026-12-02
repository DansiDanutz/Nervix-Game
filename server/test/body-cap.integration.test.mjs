/**
 * T29 against the real server on a throwaway database with the slice
 * fixtures: the cap (MAX_BODY_BYTES in routes/http.mjs) refuses an oversized
 * body on a cheap public route and on the payment webhook, and the largest
 * body each kind of route legitimately takes still goes through, kept whole:
 *
 * - a knowledge source (8000 characters kept: the largest field of any route),
 *   also in JSON's longest encoding of it, which is what the cap is sized for;
 * - an agent message with a support request (4000 + 2000 characters);
 * - a listing and a house profile at every field's limit;
 * - a signed webhook delivery with every field NervixPay documents at the
 *   200 characters the dispatcher accepts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";

import { applySliceFixtures, SESSIONS, SUBSCRIBERS } from "../seed/slice-fixtures.mjs";
import { MAX_BODY_BYTES } from "../src/routes/http.mjs";
import { signEvent } from "../src/payments-webhook.mjs";
import { pgAvailable, createThrowawayDb } from "./helpers/db.mjs";
import { pickTestPort } from "./helpers/ports.mjs";
import { startServer } from "./helpers/server.mjs";

const PORT_SLOT = 30;
const SECRET = randomBytes(32).toString("hex");
const QUICK_MS = 2000;
/** Three UTF-8 bytes per character: the widest a character kept by a length limit gets without escaping. */
const WIDE = "漢";
/** Six JSON bytes per character (\u0001): the longest encoding JSON has for one. */
const ESCAPED = "\u0001";
const TOO_LARGE = Object.freeze({ error: "payload_too_large", message: `request body exceeds ${MAX_BODY_BYTES} bytes` });
const KNOWLEDGE_LIMITS = Object.freeze({ kind: 20, content: 8000, uri: 400 });
const MESSAGE_MAX = 4000;
const SUPPORT_MESSAGE_MAX = 2000;
const WEBHOOK_FIELD_MAX = 200;
/** builder_offerings.price_minor is a Postgres integer. */
const INT4_MAX = 2_147_483_647;
const WEBHOOK_FIELDS = Object.freeze([
  "event", "orderId", "paymentLinkId", "itemName", "network", "currencyToken", "amountReceived",
  "amountReceivedBaseUnits", "transactionId", "paidAt", "customerReference", "customerEmail", "originSite",
]);

const available = pgAvailable();
let db;
let pool;
let server;

const bytesOf = (body) => Buffer.byteLength(JSON.stringify(body));

async function call(method, path, key, body) {
  const headers = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${SESSIONS[key]}`;
  const res = await fetch(`${server.base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

async function deliver(payload) {
  const signed = signEvent(payload, SECRET);
  const res = await fetch(`${server.base}/webhooks/nervixpay`, { method: "POST", headers: signed.headers, body: signed.raw });
  return { status: res.status, body: await res.json(), bytes: signed.raw.length };
}

const auditCount = async (action) => (await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE action = $1", [action])).rows[0].n;

test.before(async () => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_cap" });
  pool = new pg.Pool({ connectionString: db.url });
  await applySliceFixtures(pool);
  server = await startServer({
    port: await pickTestPort(PORT_SLOT),
    env: { DATABASE_URL: db.url, NERVIX_WORLD_TEST_SUBSCRIBER: SUBSCRIBERS.join(","), NERVIXPAY_WEBHOOK_SECRET: SECRET, SPEECH_BASE_URL: "", SPEECH_KEY: "" },
  });
});

test.after(async () => {
  server?.stop();
  await pool?.end();
  db?.drop();
});

const it = (name, fn) => test(name, { skip: available ? false : "Postgres not reachable at PGHOST" }, fn);

it("an oversized body to a cheap public route is refused quickly, and the next request is served", async () => {
  for (const path of ["/session", "/auth/login", "/auth/signup"]) {
    const started = Date.now();
    const refused = await call("POST", path, null, { displayName: "x".repeat(MAX_BODY_BYTES) });
    assert.deepEqual([refused.status, refused.body], [413, TOO_LARGE], path);
    assert.ok(Date.now() - started < QUICK_MS, `${path} answered in ${Date.now() - started} ms`);
  }
  const next = await call("POST", "/session", null, {});
  assert.equal(next.status, 200);
  assert.equal(next.body.role, "player");
  assert.equal((await fetch(`${server.base}/health`)).status, 200);
});

it("an oversized webhook delivery is refused before its signature is checked, even when the signature is valid", async () => {
  const ignored = await auditCount("webhook.ignored");
  const oversized = await deliver({ event: "payment.teleported", orderId: "np_cap", itemName: "x".repeat(MAX_BODY_BYTES) });
  assert.deepEqual([oversized.status, oversized.body], [413, TOO_LARGE]);
  assert.equal(await auditCount("webhook.ignored"), ignored, "the signed event was never dispatched");
  const sameEventInSize = await deliver({ event: "payment.teleported", orderId: "np_cap" });
  assert.deepEqual([sameEventInSize.status, sameEventInSize.body], [200, { ignored: true }], "the same signed event within the cap is dispatched");
});

it("a webhook delivery with every documented field at its 200-character limit is dispatched", async () => {
  const payload = Object.fromEntries(WEBHOOK_FIELDS.map((field) => [field, WIDE.repeat(WEBHOOK_FIELD_MAX)]));
  const before = await auditCount("webhook.ignored");
  const r = await deliver(payload);
  assert.deepEqual([r.status, r.body], [200, { ignored: true }], "signature verified, unknown event type audited");
  assert.equal(await auditCount("webhook.ignored"), before + 1);
  assert.ok(r.bytes > 7000 && r.bytes < MAX_BODY_BYTES / 4, `${r.bytes} bytes`);
});

it("the largest body a route keeps whole, a knowledge source at its limits, is accepted and stored whole", async () => {
  const source = { kind: "f".repeat(KNOWLEDGE_LIMITS.kind), content: WIDE.repeat(KNOWLEDGE_LIMITS.content), uri: `https://shop.example/${"u".repeat(KNOWLEDGE_LIMITS.uri - 21)}` };
  assert.equal(source.uri.length, KNOWLEDGE_LIMITS.uri);
  assert.ok(bytesOf(source) > 24_000 && bytesOf(source) < 25_000, `${bytesOf(source)} bytes`);
  const added = await call("POST", "/merchants/mer_test/knowledge", "test", source);
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const stored = (await call("GET", "/merchants/mer_test/knowledge", "test")).body.items.find((k) => k.id === added.body.id);
  assert.deepEqual({ kind: stored.kind, content: stored.content, uri: stored.uri }, source);
});

it("the same knowledge source in JSON's longest encoding still fits: the cap is sized for it", async () => {
  const source = Object.fromEntries(Object.entries(KNOWLEDGE_LIMITS).map(([field, max]) => [field, ESCAPED.repeat(max)]));
  assert.ok(bytesOf(source) > 50_000 && bytesOf(source) <= MAX_BODY_BYTES, `${bytesOf(source)} bytes`);
  const added = await call("POST", "/merchants/mer_test/knowledge", "test", source);
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const stored = (await call("GET", "/merchants/mer_test/knowledge", "test")).body.items.find((k) => k.id === added.body.id);
  assert.equal(stored.content.length, KNOWLEDGE_LIMITS.content);
});

it("an agent message and its support request at their limits are accepted and kept whole", async () => {
  const body = { message: WIDE.repeat(MESSAGE_MAX), tool: "request_support", args: { message: WIDE.repeat(SUPPORT_MESSAGE_MAX) } };
  assert.ok(bytesOf(body) > 18_000 && bytesOf(body) < 19_000, `${bytesOf(body)} bytes`);
  const said = await call("POST", "/agent/prop_openplayers/message", "visitor", body);
  assert.equal(said.status, 200, JSON.stringify(said.body).slice(0, 200));
  assert.equal(said.body.history.at(-1).content, body.message);
  assert.equal(said.body.actions[0].args.message, body.args.message);
});

it("a listing and a house profile at every field's limit are accepted", async () => {
  const listing = {
    name: WIDE.repeat(80), description: WIDE.repeat(400), priceMinor: INT4_MAX, currency: "EUR",
    appUrl: `https://shop.example/${"a".repeat(379)}`, category: "drink", slot: 31, sortOrder: -10000, active: true,
  };
  assert.equal(listing.appUrl.length, 400);
  const added = await call("POST", "/houses/prop_test/listings", "test", listing);
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.deepEqual([added.body.offering.name, added.body.offering.description, added.body.offering.appUrl], [listing.name, listing.description, listing.appUrl]);
  const profile = {
    welcome: WIDE.repeat(280), decor: { theme: "workshop", accent: "#AABBCC", banner: true },
    display: { featuredListingIds: [added.body.offering.id], showApp: true }, websiteUrl: `https://shop.example/${"w".repeat(379)}`,
  };
  const saved = await call("PATCH", "/houses/prop_test/profile", "test", profile);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.profile.welcome, profile.welcome);
  assert.ok(bytesOf(listing) < 3000 && bytesOf(profile) < 3000, "every other write is a few kilobytes at most");
});
