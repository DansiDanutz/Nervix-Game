/** scripts/deploy/serve.mjs: static client, SPA fallback, /api proxy, /presence upgrade proxy, headers. */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket, { WebSocketServer } from "ws";

import {
  createServeServer, stripApiPrefix, resolveStaticPath, forwardedFor, contentSecurityPolicy, CONTENT_TYPES, MAX_BODY_BYTES,
} from "../../scripts/deploy/serve.mjs";

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const close = (server) => new Promise((done) => server.close(() => done()));

/** A fake API that echoes what it received, plus a presence socket that echoes frames. */
async function startFakeApi() {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
      res.writeHead(200, { "content-type": "application/json", "set-cookie": "nervix_session=abc; Path=/; HttpOnly" });
      res.end(JSON.stringify({ url: req.url, xff: req.headers["x-forwarded-for"] ?? null, host: req.headers.host }));
    });
  });
  const wss = new WebSocketServer({ server, path: "/presence" });
  wss.on("connection", (ws, req) => {
    ws.send(JSON.stringify({ type: "hello", xff: req.headers["x-forwarded-for"], cookie: req.headers.cookie ?? null }));
    ws.on("message", (m) => ws.send(String(m)));
  });
  const port = await listen(server);
  return { port, seen, stop: async () => { for (const c of wss.clients) c.terminate(); wss.close(); await close(server); } };
}

function makeDist() {
  const dir = mkdtempSync(join(tmpdir(), "nervix-serve-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><div id=root></div>");
  writeFileSync(join(dir, "assets", "index-abc123.js"), "console.log(1)");
  writeFileSync(join(dir, "city.glb"), "glTF");
  writeFileSync(join(dir, "basis.ktx2"), "ktx");
  writeFileSync(join(dir, "decoder.wasm"), "wasm");
  const outside = mkdtempSync(join(tmpdir(), "nervix-secret-"));
  writeFileSync(join(outside, "secret.txt"), "top secret");
  symlinkSync(join(outside, "secret.txt"), join(dir, "link.txt"));
  return { dir, outside, cleanup: () => { rmSync(dir, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); } };
}

async function withStack(fn) {
  const api = await startFakeApi();
  const dist = makeDist();
  const web = await createServeServer({ distDir: dist.dir, apiUrl: `http://127.0.0.1:${api.port}`, publicOrigin: "https://demo.example:10000" });
  const port = await listen(web);
  try {
    await fn({ base: `http://127.0.0.1:${port}`, port, api, dist });
  } finally {
    web.closeAllConnections?.();
    await close(web);
    await api.stop();
    dist.cleanup();
  }
}

/** A raw HTTP request, so paths are sent exactly as written (fetch normalises "..") . */
function rawGet(port, path) {
  return new Promise((done, fail) => {
    const socket = net.connect(port, "127.0.0.1", () => socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let data = "";
    socket.on("data", (c) => { data += c; });
    socket.on("end", () => done({ status: Number(data.split(" ")[1]), body: data.split("\r\n\r\n").slice(1).join("\r\n\r\n") }));
    socket.on("error", fail);
  });
}

test("stripApiPrefix matches app/vite.config.ts: /api/x -> /x, /api -> /, other paths untouched", () => {
  assert.equal(stripApiPrefix("/api/me"), "/me");
  assert.equal(stripApiPrefix("/api/world/houses?x=1"), "/world/houses?x=1");
  assert.equal(stripApiPrefix("/api"), "/");
  assert.equal(stripApiPrefix("/api?x=1"), "/?x=1");
  assert.equal(stripApiPrefix("/apix"), null);
  assert.equal(stripApiPrefix("/assets/api.js"), null);
});

test("resolveStaticPath refuses traversal, encoded traversal, backslashes and NUL", () => {
  const root = "/srv/dist";
  assert.equal(resolveStaticPath(root, "/assets/a.js"), "/srv/dist/assets/a.js");
  assert.equal(resolveStaticPath(root, "/a/../index.html"), "/srv/dist/index.html");
  assert.equal(resolveStaticPath(root, "/../etc/passwd"), null);
  assert.equal(resolveStaticPath(root, "/%2e%2e/%2e%2e/etc/passwd"), null);
  assert.equal(resolveStaticPath(root, "/../dist-other/x"), null);
  assert.equal(resolveStaticPath(root, "/..%5c..%5cetc"), null);
  assert.equal(resolveStaticPath(root, "/a%00.js"), null);
  assert.equal(resolveStaticPath(root, "/%E0%A4%A"), null);
});

test("forwardedFor trusts the right-most X-Forwarded-For only from a loopback socket", () => {
  const req = (remoteAddress, xff) => ({ socket: { remoteAddress }, headers: xff === undefined ? {} : { "x-forwarded-for": xff } });
  assert.equal(forwardedFor(req("127.0.0.1", "6.6.6.6, 203.0.113.9")), "203.0.113.9");
  assert.equal(forwardedFor(req("::1", "203.0.113.9")), "203.0.113.9");
  assert.equal(forwardedFor(req("127.0.0.1")), "127.0.0.1");
  assert.equal(forwardedFor(req("127.0.0.1", "not-an-ip")), "127.0.0.1");
  assert.equal(forwardedFor(req("198.51.100.7", "1.2.3.4")), "198.51.100.7");
});

test("content types cover the client's assets, including .glb, .ktx2 and .wasm", () => {
  assert.equal(CONTENT_TYPES[".glb"], "model/gltf-binary");
  assert.equal(CONTENT_TYPES[".ktx2"], "image/ktx2");
  assert.equal(CONTENT_TYPES[".wasm"], "application/wasm");
  assert.equal(CONTENT_TYPES[".js"], "text/javascript; charset=utf-8");
});

test("static files, SPA fallback, 404 for missing assets, traversal and symlink escape refused", async () => {
  await withStack(async ({ base, port }) => {
    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get("content-type"), /text\/html/);
    assert.equal(index.headers.get("cache-control"), "no-cache");

    const spa = await fetch(`${base}/plaza/some/route`);
    assert.equal(spa.status, 200);
    assert.match(await spa.text(), /id=root/);

    const asset = await fetch(`${base}/assets/index-abc123.js`);
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.match(asset.headers.get("content-type"), /text\/javascript/);

    assert.equal((await fetch(`${base}/city.glb`)).headers.get("content-type"), "model/gltf-binary");
    assert.equal((await fetch(`${base}/basis.ktx2`)).headers.get("content-type"), "image/ktx2");
    assert.equal((await fetch(`${base}/decoder.wasm`)).headers.get("content-type"), "application/wasm");
    assert.equal((await fetch(`${base}/assets/missing-123.js`)).status, 404);

    const escaped = await rawGet(port, "/../../../../etc/passwd");
    assert.ok([400, 404].includes(escaped.status), `status ${escaped.status}`);
    assert.doesNotMatch(escaped.body, /root:/);
    const encoded = await rawGet(port, "/%2e%2e/%2e%2e/%2e%2e/etc/passwd");
    assert.doesNotMatch(encoded.body, /root:/);
    const link = await fetch(`${base}/link.txt`);
    assert.equal(link.status, 404);
    assert.doesNotMatch(await link.text(), /top secret/);

    assert.equal((await fetch(`${base}/`, { method: "POST" })).status, 405);
  });
});

test("security headers are on static and proxied responses; CSP allows same-origin wss and wasm, forbids framing", async () => {
  await withStack(async ({ base }) => {
    for (const path of ["/", "/api/health"]) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
      assert.equal(res.headers.get("referrer-policy"), "no-referrer", path);
      assert.equal(res.headers.get("x-frame-options"), "DENY", path);
      const csp = res.headers.get("content-security-policy");
      assert.match(csp, /frame-ancestors 'none'/, path);
      assert.match(csp, /frame-src https:;/, path, "merchant sites inside their houses");
      assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/, path);
      assert.match(csp, /connect-src 'self' blob: data: wss:\/\/demo\.example:10000/, path, "GLTFLoader fetches GLB textures from blob: URLs");
      assert.equal(res.headers.get("strict-transport-security"), null, "no HSTS: it would cover every port of the tailnet host");
    }
    assert.doesNotMatch(contentSecurityPolicy(), /(^|\s)'unsafe-eval'/, "only wasm compilation is allowed, never eval");
  });
});

test("/api is proxied with the prefix stripped, cookies and Set-Cookie pass, X-Forwarded-For is overwritten", async () => {
  await withStack(async ({ base, api }) => {
    const res = await fetch(`${base}/api/auth/login?x=1`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "nervix_session=s1", "x-forwarded-for": "6.6.6.6" },
      body: JSON.stringify({ email: "a@example.test" }),
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("set-cookie"), /nervix_session=abc/);
    const body = await res.json();
    assert.equal(body.url, "/auth/login?x=1");
    const seen = api.seen.at(-1);
    assert.equal(seen.body, JSON.stringify({ email: "a@example.test" }));
    assert.equal(seen.headers.cookie, "nervix_session=s1");
    // The test client is loopback, so its own right-most entry is the only one kept.
    assert.equal(seen.headers["x-forwarded-for"], "6.6.6.6");
    await fetch(`${base}/api/me`, { headers: { "x-forwarded-for": "9.9.9.9, 6.6.6.6" } });
    assert.equal(api.seen.at(-1).headers["x-forwarded-for"], "6.6.6.6");
    await fetch(`${base}/api/me`);
    assert.equal(api.seen.at(-1).headers["x-forwarded-for"], "127.0.0.1");
    assert.equal((await (await fetch(`${base}/api`)).json()).url, "/");
  });
});

test("oversized request bodies are refused with 413 before reaching the API", async () => {
  await withStack(async ({ base, api }) => {
    const before = api.seen.length;
    const res = await fetch(`${base}/api/auth/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(MAX_BODY_BYTES + 1) });
    assert.equal(res.status, 413);
    assert.equal(api.seen.length, before);
  });
});

test("the API being down is a 502, not a crash", async () => {
  const dist = makeDist();
  const web = await createServeServer({ distDir: dist.dir, apiUrl: "http://127.0.0.1:9" });
  const port = await listen(web);
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/health`)).status, 502);
  } finally {
    await close(web);
    dist.cleanup();
  }
});

test("/presence WebSocket upgrades are proxied both ways with the cookie and one X-Forwarded-For; other upgrade paths are dropped", async () => {
  await withStack(async ({ port }) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/presence`, { headers: { cookie: "nervix_session=s2", "x-forwarded-for": "1.1.1.1, 203.0.113.5" } });
    const frames = [];
    const gotTwo = new Promise((done, fail) => {
      ws.on("message", (m) => { frames.push(JSON.parse(String(m))); if (frames.length === 2) done(); });
      ws.on("error", fail);
    });
    await new Promise((done, fail) => { ws.on("open", done); ws.on("error", fail); });
    ws.send(JSON.stringify({ type: "ping" }));
    await gotTwo;
    assert.deepEqual(frames[0], { type: "hello", xff: "203.0.113.5", cookie: "nervix_session=s2" });
    assert.deepEqual(frames[1], { type: "ping" });
    ws.close();

    const other = new WebSocket(`ws://127.0.0.1:${port}/not-presence`);
    await new Promise((done) => { other.on("error", () => done()); other.on("close", () => done()); });
    assert.notEqual(other.readyState, WebSocket.OPEN);
  });
});
