/**
 * A JSON write whose body does not parse is answered 400 `invalid_json` with a
 * fixed message. The parser's own text ("Unexpected token ... is not valid
 * JSON", which quotes the input) never reaches the client. The status is the
 * 400 the dispatcher always gave.
 *
 * So is a body that parses to something other than an object (`null`, an
 * array, a string, a number): handlers read fields off their body, and `null`
 * made the ones that do so unguarded throw, a 500 with a logged stack per
 * request. Only a route that judges the shape of its own body and is listed
 * in OWN_BODY_SHAPE_ROUTES is handed whatever parsed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Readable } from "node:stream";

import { createContext } from "../src/routes/context.mjs";
import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { BodyError, readJson, readRaw } from "../src/routes/http.mjs";
import { createRoutes } from "../src/routes/index.mjs";
import { OWN_BODY_SHAPE_ROUTES, rawBodyRoute } from "../src/routes/write-guard.mjs";

const INVALID_JSON = Object.freeze({ error: "invalid_json", message: "request body is not valid JSON" });
const MARKER = "ECHO-ME-41c9";
/** Bodies JSON.parse refuses; the first quotes the marker in the parser's own message. */
const MALFORMED = Object.freeze([`${MARKER}`, `{"a":"${MARKER}"`, "{bad", '{"a":1,}', "nul", "   ", "﻿{}", "{'a':1}", "\u0000"]);
const PARSER_TEXT = /SyntaxError|Unexpected|Expected|position|line \d|column \d|token/i;

const NOT_AN_OBJECT = Object.freeze({ error: "invalid_json", message: "request body must be a JSON object" });
/** Valid JSON that is not an object. The first four are the shapes a client is most likely to send by mistake or on purpose. */
const NON_OBJECTS = Object.freeze(["null", "[]", '"x"', "123", "true", "false", "0", '""', '[{"a":1}]', "-1.5e3"]);
const WRITE_METHODS = Object.freeze(["POST", "PATCH", "PUT"]);

const fakeRequest = (text) => Object.assign(Readable.from([Buffer.from(text)]), { headers: {} });

test("readJson refuses a body that does not parse with a fixed 400, never the parser's message", async () => {
  for (const text of MALFORMED) {
    await assert.rejects(readJson(fakeRequest(text)), (error) => {
      assert.ok(error instanceof BodyError, JSON.stringify(text));
      assert.deepEqual({ status: error.status, error: error.code, message: error.message }, { status: 400, ...INVALID_JSON });
      assert.equal(error.cause, undefined, "the SyntaxError is not carried along");
      return true;
    });
  }
});

test("readJson still parses any JSON value, and readRaw does not parse at all", async () => {
  assert.deepEqual(await readJson(fakeRequest(' {"a":[1,2,{"b":null}]} ')), { a: [1, 2, { b: null }] });
  assert.deepEqual(await readJson(fakeRequest("[1]")), [1]);
  assert.equal((await readRaw(fakeRequest("{bad"))).toString(), "{bad");
});

const calls = [];
const [OWN_SHAPE_ROUTE] = OWN_BODY_SHAPE_ROUTES;
const ROUTES = Object.freeze({
  "POST /thing": async (body) => (calls.push(body), { ok: true }),
  "PATCH /thing": async (body) => (calls.push(body), { ok: true }),
  "PUT /thing": async (body) => (calls.push(body), { ok: true }),
  // What an unguarded handler does with its body: `null.name` is a TypeError, which the dispatcher answers 500 and logs.
  "POST /reads-a-field": async (body) => (calls.push(body), { name: body.name ?? null }),
  [OWN_SHAPE_ROUTE]: async (body) => (calls.push(body), { ok: true }),
  "POST /hook": rawBodyRoute(async ({ raw }) => (calls.push(raw.toString()), { ok: true }), { hmacVerified: true }),
});
let server;
let base;

test.before(async () => {
  server = http.createServer(createRequestHandler(ROUTES, { allowedOrigins: [] }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => server.close(r)));
test.beforeEach(() => {
  calls.length = 0;
});

const post = (body, path = "/thing", method = "POST") => fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body });

test("a malformed JSON write is answered 400 invalid_json with the usual headers, and never reaches the handler", async () => {
  for (const text of MALFORMED) {
    const res = await post(text);
    const raw = await res.text();
    assert.equal(res.status, 400, JSON.stringify(text));
    assert.deepEqual(JSON.parse(raw), INVALID_JSON);
    assert.equal(raw.includes(MARKER), false, "no echo of the input");
    assert.doesNotMatch(raw, PARSER_TEXT);
    assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin");
  }
  assert.equal(calls.length, 0);
});

test("an empty body is still an empty object, and a valid body still reaches the handler", async () => {
  assert.equal((await post("")).status, 200);
  assert.equal((await post('{"x":1}')).status, 200);
  assert.deepEqual(calls, [{}, { x: 1 }]);
});

test("a raw-body route is handed malformed JSON as bytes: parsing it is the handler's business", async () => {
  assert.equal((await post("{bad", "/hook")).status, 200);
  assert.deepEqual(calls, ["{bad"]);
});

test("a JSON body that is not an object is answered 400 with the usual headers and never reaches the handler", async () => {
  for (const method of WRITE_METHODS) {
    for (const text of NON_OBJECTS) {
      const res = await post(text, "/thing", method);
      assert.equal(res.status, 400, `${method} ${text}`);
      assert.deepEqual(await res.json(), NOT_AN_OBJECT, `${method} ${text}`);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("referrer-policy"), "strict-origin");
    }
  }
  assert.equal(calls.length, 0);
});

test("null no longer reaches a handler that reads a field off its body: a 400, not a 500 with a logged stack", async () => {
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.join(" "));
  try {
    for (const text of NON_OBJECTS) {
      const res = await post(text, "/reads-a-field");
      assert.deepEqual([res.status, await res.json()], [400, NOT_AN_OBJECT], text);
    }
    assert.deepEqual([(await post('{"name":"Mara"}', "/reads-a-field")).status, (await post("", "/reads-a-field")).status], [200, 200]);
  } finally {
    console.error = original;
  }
  assert.deepEqual(logged, [], "nothing was logged");
  assert.deepEqual(calls, [{ name: "Mara" }, {}]);
});

test("an object still reaches the handler, empty, nested or with an array inside", async () => {
  const objects = ["{}", ' {"a":[1,null,{"b":"c"}]} ', '{"list":[]}', '{"__proto__":{"x":1}}'];
  for (const text of objects) assert.equal((await post(text)).status, 200, text);
  assert.equal(calls.length, objects.length);
  assert.deepEqual(calls[1], { a: [1, null, { b: "c" }] });
});

test("a route listed as judging its own body shape is handed whatever parsed", async () => {
  const path = OWN_SHAPE_ROUTE.split(" ")[1];
  for (const text of NON_OBJECTS) assert.equal((await post(text, path)).status, 200, text);
  assert.deepEqual(calls, NON_OBJECTS.map((text) => JSON.parse(text)));
});

test("a raw-body route is not parsed, so the rule does not apply to it", async () => {
  assert.equal((await post("null", "/hook")).status, 200);
  assert.deepEqual(calls, ["null"]);
});

test("the journal is the only route that judges its own body shape, and it answers each shape itself, never with a 500", async () => {
  assert.deepEqual(OWN_BODY_SHAPE_ROUTES, ["POST /me/journal"]);
  assert.ok(Object.isFrozen(OWN_BODY_SHAPE_ROUTES));
  const routes = createRoutes(createContext({ env: { NODE_ENV: "test" } }));
  for (const key of OWN_BODY_SHAPE_ROUTES) assert.equal(typeof routes[key], "function", `${key} is a real route`);
  const real = http.createServer(createRequestHandler(routes, { allowedOrigins: [] }));
  await new Promise((r) => real.listen(0, "127.0.0.1", r));
  const at = `http://127.0.0.1:${real.address().port}`;
  const send = (path, text) => fetch(`${at}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: text });
  try {
    for (const text of NON_OBJECTS) {
      const own = await send("/me/journal", text);
      const answer = await own.json();
      assert.ok(own.status >= 400 && own.status < 500, `${text}: ${own.status}`);
      assert.notDeepEqual(answer, NOT_AN_OBJECT, `${text}: the journal's own answer, not the dispatcher's`);
      const other = await send("/session", text);
      assert.deepEqual([other.status, await other.json()], [400, NOT_AN_OBJECT], `POST /session ${text}`);
    }
  } finally {
    await new Promise((r) => real.close(r));
  }
});
