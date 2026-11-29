/**
 * M1 (T5): the dispatcher accepts writes only as JSON (415 otherwise; the
 * raw-body webhook excepted), refuses cookie-authenticated writes from another
 * origin (403), and sends nosniff and Referrer-Policy on every response.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { hostRefusal, rawBodyRoute } from "../src/routes/write-guard.mjs";

const calls = [];
const ROUTES = Object.freeze({
  "GET /thing": async () => ({ ok: true }),
  "POST /thing": async (body) => (calls.push(body), { ok: true }),
  "DELETE /thing": async () => (calls.push("delete"), { ok: true }),
  "POST /webhooks/nervixpay": rawBodyRoute(async ({ raw }) => ({ bytes: raw.length }), { hmacVerified: true }),
});
const ALLOWED = "https://world.example";
let server;
let base;

test.before(async () => {
  server = http.createServer(createRequestHandler(ROUTES, { allowedOrigins: [ALLOWED] }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => server.close(r)));
test.beforeEach(() => {
  calls.length = 0;
});

const JSON_TYPE = { "content-type": "application/json" };
const post = (headers, body = "{}", method = "POST", path = "/thing") => fetch(`${base}${path}`, { method, headers, body });

test("a form-encoded POST is refused with 415 and never reaches the handler", async () => {
  const res = await post({ "content-type": "application/x-www-form-urlencoded" }, "a=1");
  assert.equal(res.status, 415);
  assert.equal((await res.json()).error, "unsupported_media_type");
  assert.equal(calls.length, 0);
});

test("text/plain, multipart and missing content types are refused with 415", async () => {
  for (const headers of [{ "content-type": "text/plain" }, { "content-type": "multipart/form-data; boundary=x" }, {}]) {
    assert.equal((await post(headers, "{}")).status, 415, JSON.stringify(headers));
  }
  assert.equal((await post({}, undefined, "DELETE")).status, 415, "DELETE is a write too");
  assert.equal(calls.length, 0);
});

test("JSON writes, with or without a charset, still work", async () => {
  assert.equal((await post(JSON_TYPE, '{"x":1}')).status, 200);
  assert.equal((await post({ "content-type": "Application/JSON; charset=utf-8" }, '{"x":2}')).status, 200);
  assert.deepEqual(calls, [{ x: 1 }, { x: 2 }]);
});

test("the raw-body webhook is exempt from the JSON rule", async () => {
  const res = await post({ "content-type": "text/plain" }, "signed-bytes", "POST", "/webhooks/nervixpay");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { bytes: 12 });
});

test("a cookie-authenticated write from a foreign Origin is refused with 403", async () => {
  const res = await post({ ...JSON_TYPE, cookie: "nervix_session=s1", origin: "https://evil.example" });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, "cross_origin");
  assert.equal(calls.length, 0);
});

test("a cookie-authenticated write marked Sec-Fetch-Site: cross-site is refused with 403", async () => {
  const res = await post({ ...JSON_TYPE, cookie: "nervix_session=s1", "sec-fetch-site": "cross-site" });
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

test("same-host, loopback and allow-listed origins may write with a cookie", async () => {
  for (const origin of [base, "http://localhost:5173", ALLOWED]) {
    const res = await post({ ...JSON_TYPE, cookie: "nervix_session=s1", origin, "sec-fetch-site": "same-origin" });
    assert.equal(res.status, 200, origin);
  }
  assert.equal((await post({ ...JSON_TYPE, cookie: "nervix_session=s1" })).status, 200, "no Origin: a non-browser client");
});

test("writes without the session cookie and cookie reads are not origin-checked", async () => {
  assert.equal((await post({ ...JSON_TYPE, authorization: "Bearer s1", origin: "https://evil.example" })).status, 200);
  const read = await fetch(`${base}/thing`, { headers: { cookie: "nervix_session=s1", origin: "https://evil.example" } });
  assert.equal(read.status, 200);
});

test("every response carries nosniff and a strict Referrer-Policy", async () => {
  const responses = [
    await fetch(`${base}/thing`),
    await fetch(`${base}/nope`),
    await post({ "content-type": "text/plain" }),
    await post(JSON_TYPE, "{bad"),
  ];
  assert.deepEqual(responses.map((r) => r.status), [200, 404, 415, 400]);
  for (const res of responses) {
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin");
  }
});

/** A request over node:http, which (unlike fetch) may set Host; resolves { status, body } or rejects after `timeoutMs`. */
function rawRequest(port, { method = "POST", path = "/thing", headers = {}, body = "{}" }, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`no response within ${timeoutMs} ms`)));
    req.on("error", reject);
    if (body === null) req.end();
    else req.end(body);
  });
}

test("a write with a malformed session cookie gets a 400, not a hung socket", async () => {
  const { port } = server.address();
  const res = await rawRequest(port, { headers: { ...JSON_TYPE, cookie: "nervix_session=%E0" } });
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test("with a trusted-host list, a request for any other Host is refused before routing (DNS rebinding)", async () => {
  const guarded = http.createServer(createRequestHandler(ROUTES, { trustedHosts: ["localhost", "127.0.0.1", "world.example"] }));
  await new Promise((r) => guarded.listen(0, "127.0.0.1", r));
  const { port } = guarded.address();
  try {
    const rebound = { host: `rebind.attacker.test:${port}`, origin: `http://rebind.attacker.test:${port}` };
    const write = await rawRequest(port, { headers: { ...JSON_TYPE, ...rebound, cookie: "nervix_session=s1" } });
    assert.equal(write.status, 421);
    assert.equal(write.body.error, "untrusted_host");
    const read = await rawRequest(port, { method: "GET", headers: rebound, body: null });
    assert.equal(read.status, 421, "reads are refused too");
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, "WORLD.example"]) {
      const res = await rawRequest(port, { headers: { ...JSON_TYPE, host, cookie: "nervix_session=s1", origin: `http://${host}` } });
      assert.equal(res.status, 200, host);
    }
    assert.equal(hostRefusal({ headers: {} }, ["localhost"])?.status, 421, "a missing Host is not trusted");
  } finally {
    await new Promise((r) => guarded.close(r));
  }
});

test("without a trusted-host list every Host is served (email-backed and public-demo runs)", async () => {
  const { port } = server.address();
  const res = await rawRequest(port, { method: "GET", headers: { host: "anything.example" }, body: null });
  assert.equal(res.status, 200);
});
