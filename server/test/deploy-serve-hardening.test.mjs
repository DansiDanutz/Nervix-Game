/** scripts/deploy/serve.mjs and install.sh hardening: '//' paths, revalidation, aborted uploads, timeouts, failed-install cleanup. */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createServeServer, stripApiPrefix, REQUEST_TIMEOUT_MS, HEADERS_TIMEOUT_MS } from "../../scripts/deploy/serve.mjs";

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const close = (server) => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); });
const INSTALL = readFileSync(new URL("../../scripts/deploy/install.sh", import.meta.url), "utf8");

async function withServe(apiHandler, fn) {
  const api = http.createServer(apiHandler);
  const apiPort = await listen(api);
  const dist = mkdtempSync(join(tmpdir(), "nervix-serve-h-"));
  writeFileSync(join(dist, "index.html"), "<!doctype html><div id=root></div>");
  writeFileSync(join(dist, "house.glb"), "glTF-bytes");
  const web = await createServeServer({ distDir: dist, apiUrl: `http://127.0.0.1:${apiPort}` });
  const port = await listen(web);
  try {
    await fn({ base: `http://127.0.0.1:${port}`, port, web });
  } finally {
    await close(web);
    await close(api);
    rmSync(dist, { recursive: true, force: true });
  }
}

test("stripApiPrefix collapses leading slashes, so '/api//' never reaches the API as '//'", () => {
  assert.equal(stripApiPrefix("/api//"), "/");
  assert.equal(stripApiPrefix("/api//x//y"), "/x//y");
  assert.equal(stripApiPrefix("/api///health"), "/health");
  assert.equal(stripApiPrefix("/api/me"), "/me");
});

test("static files carry ETag and Last-Modified and answer a matching revalidation with 304", async () => {
  await withServe((_q, r) => r.end(), async ({ base }) => {
    const first = await fetch(`${base}/house.glb`);
    assert.equal(first.status, 200);
    await first.arrayBuffer();
    const etag = first.headers.get("etag");
    const modified = first.headers.get("last-modified");
    assert.match(etag ?? "", /^W\/"[0-9a-f]+-[0-9a-f]+"$/);
    assert.ok(modified);
    const byTag = await fetch(`${base}/house.glb`, { headers: { "if-none-match": etag } });
    assert.equal(byTag.status, 304);
    assert.equal((await byTag.text()).length, 0);
    assert.equal(byTag.headers.get("x-content-type-options"), "nosniff", "security headers on 304 too");
    const byDate = await fetch(`${base}/house.glb`, { headers: { "if-modified-since": modified } });
    assert.equal(byDate.status, 304);
    const stale = await fetch(`${base}/house.glb`, { headers: { "if-none-match": 'W/"0-0"' } });
    assert.equal(stale.status, 200);
  });
});

test("a client that aborts mid-upload also ends the upstream request", async () => {
  let upstreamClosed;
  const sawClose = new Promise((done) => { upstreamClosed = done; });
  await withServe((req) => {
    req.on("data", () => {});
    req.on("close", () => upstreamClosed(true));
  }, async ({ port }) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write("POST /api/auth/signup HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{\"a\":");
      setTimeout(() => socket.destroy(), 100);
    });
    socket.on("error", () => {});
    const result = await Promise.race([sawClose, new Promise((done) => setTimeout(() => done(false), 2000))]);
    assert.equal(result, true, "the upstream request was closed after the client went away");
  });
});

test("the web server sets explicit request and header timeouts", async () => {
  assert.ok(REQUEST_TIMEOUT_MS > 0 && REQUEST_TIMEOUT_MS <= 60_000);
  assert.ok(HEADERS_TIMEOUT_MS > 0 && HEADERS_TIMEOUT_MS <= REQUEST_TIMEOUT_MS);
  await withServe((_q, r) => r.end(), async ({ web }) => {
    assert.equal(web.requestTimeout, REQUEST_TIMEOUT_MS);
    assert.equal(web.headersTimeout, HEADERS_TIMEOUT_MS);
  });
});

test("install.sh removes the installed plists when the health check fails, so a broken deploy cannot start at login", () => {
  const failHealth = /fail_health\(\) \{([^\n]*)\}/.exec(INSTALL)?.[1] ?? "";
  assert.match(failHealth, /remove_agents|rm -f/);
  assert.match(INSTALL, /rm -f "\$AGENTS_DIR\/\$\{label\}\.plist"/);
});

test("install.sh applies a migration and records it in one psql invocation", () => {
  // The loop lives in scripts/deploy/lib.sh (shared with the isolated installer); the file goes in on stdin.
  const LIB = readFileSync(new URL("../../scripts/deploy/lib.sh", import.meta.url), "utf8");
  assert.match(INSTALL, /deploy_apply_migrations "\$CHECKOUT" psql /);
  assert.match(LIB, /"\$\{psql_cmd\[@\]\}" -f - -c "INSERT INTO \$\{DEPLOY_LEDGER_TABLE\}/);
  assert.doesNotMatch(LIB, /^\s*"\$\{psql_cmd\[@\]\}" -f -\s*(<.*)?$/m);
});
