/**
 * A JSON write whose body does not parse is answered 400 `invalid_json` with a
 * fixed message. The parser's own text ("Unexpected token ... is not valid
 * JSON", which quotes the input) never reaches the client. The status is the
 * 400 the dispatcher always gave.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Readable } from "node:stream";

import { createRequestHandler } from "../src/routes/dispatch.mjs";
import { BodyError, readJson, readRaw } from "../src/routes/http.mjs";
import { rawBodyRoute } from "../src/routes/write-guard.mjs";

const INVALID_JSON = Object.freeze({ error: "invalid_json", message: "request body is not valid JSON" });
const MARKER = "ECHO-ME-41c9";
/** Bodies JSON.parse refuses; the first quotes the marker in the parser's own message. */
const MALFORMED = Object.freeze([`${MARKER}`, `{"a":"${MARKER}"`, "{bad", '{"a":1,}', "nul", "   ", "﻿{}", "{'a':1}", "\u0000"]);
const PARSER_TEXT = /SyntaxError|Unexpected|Expected|position|line \d|column \d|token/i;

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
const ROUTES = Object.freeze({
  "POST /thing": async (body) => (calls.push(body), { ok: true }),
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

const post = (body, path = "/thing") => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body });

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
