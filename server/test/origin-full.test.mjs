/**
 * M4: the same-host rule compares the full origin (scheme, host and port),
 * not just the hostname. The loopback dev flow (a Vite page on localhost
 * talking to the API on 127.0.0.1, any ports) and the allow-list keep working;
 * the request scheme is the proxy's X-Forwarded-Proto only from a loopback
 * socket (scripts/deploy/serve.mjs), else plain http.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { originAllowed } from "../src/presence-origin.mjs";

const req = (origin, host, { proto, remote = "127.0.0.1" } = {}) => ({
  headers: { origin, host, ...(proto ? { "x-forwarded-proto": proto } : {}) },
  socket: { remoteAddress: remote },
});

test("another port or scheme on the same hostname is not the same origin", () => {
  assert.equal(originAllowed(req("http://world.example:9999", "world.example"), []), false, "other port");
  assert.equal(originAllowed(req("http://world.example:9999", "world.example:8080"), []), false, "other explicit port");
  assert.equal(originAllowed(req("https://world.example", "world.example"), []), false, "https page, plain-http request");
  assert.equal(originAllowed(req("http://world.example", "world.example", { proto: "https" }), []), false, "http page, https request");
});

test("the exact same origin is allowed, default ports included", () => {
  assert.equal(originAllowed(req("http://world.example", "world.example"), []), true);
  assert.equal(originAllowed(req("http://world.example", "world.example:80"), []), true);
  assert.equal(originAllowed(req("http://World.Example:8080", "world.example:8080"), []), true);
  assert.equal(originAllowed(req("https://world.example:10000", "world.example:10000", { proto: "https" }), []), true, "behind serve.mjs");
  assert.equal(originAllowed(req("https://world.example", "world.example:443", { proto: "https" }), []), true);
});

test("X-Forwarded-Proto counts only from a loopback socket", () => {
  assert.equal(originAllowed(req("https://world.example", "world.example", { proto: "https", remote: "203.0.113.4" }), []), false);
});

test("the loopback dev flow and the allow-list still pass", () => {
  assert.equal(originAllowed(req("http://localhost:5173", "127.0.0.1:28797"), []), true, "Vite dev proxy (changeOrigin)");
  assert.equal(originAllowed(req("http://127.0.0.1:4173", "localhost:28797"), []), true);
  assert.equal(originAllowed(req("https://world.example:10000", "world.example"), ["https://world.example:10000"]), true, "public demo allow-list");
  assert.equal(originAllowed(req("http://localhost:5173", "world.example"), []), false);
});
