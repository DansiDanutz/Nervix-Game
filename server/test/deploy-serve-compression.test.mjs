/** scripts/deploy/serve.mjs precompressed assets and scripts/deploy/precompress.mjs. */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, utimesSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

import { createServeServer, preferredEncodings } from "../../scripts/deploy/serve.mjs";
import { COMPRESSIBLE, precompressDir } from "../../scripts/deploy/precompress.mjs";

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const close = (server) => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); });
const INSTALL = readFileSync(new URL("../../scripts/deploy/install.sh", import.meta.url), "utf8");
const DEPLOY_LIB = readFileSync(new URL("../../scripts/deploy/lib.sh", import.meta.url), "utf8");

/** Compressible, repetitive payloads well above the size floor. */
const GLB = Buffer.from("glTF".padEnd(64, "x").repeat(400));
const JS = Buffer.from("export const city = 'nervix';\n".repeat(200));

function makeDist() {
  const dir = mkdtempSync(join(tmpdir(), "nervix-serve-z-"));
  mkdirSync(join(dir, "assets"));
  mkdirSync(join(dir, "slice"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><div id=root></div>");
  writeFileSync(join(dir, "slice", "square.glb"), GLB);
  writeFileSync(join(dir, "assets", "index-abc123.js"), JS);
  writeFileSync(join(dir, "tiny.json"), "{}");
  writeFileSync(join(dir, "photo.png"), Buffer.alloc(4096, 7));
  return dir;
}

/** A raw GET with exact request headers; the body is returned undecoded. */
function get(port, path, headers = {}, method = "GET") {
  return new Promise((done, fail) => {
    const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", fail);
    req.end();
  });
}

async function withServe(fn, { compress = true } = {}) {
  const dist = makeDist();
  if (compress) await precompressDir(dist);
  const web = await createServeServer({ distDir: dist, apiUrl: "http://127.0.0.1:9" });
  const port = await listen(web);
  try {
    await fn({ port, dist });
  } finally {
    await close(web);
    rmSync(dist, { recursive: true, force: true });
  }
}

test("Accept-Encoding negotiation prefers br, then gzip, and honours q=0", () => {
  assert.deepEqual(preferredEncodings("gzip, deflate, br"), ["br", "gzip"]);
  assert.deepEqual(preferredEncodings("gzip"), ["gzip"]);
  assert.deepEqual(preferredEncodings("br;q=0, gzip;q=0.5"), ["gzip"]);
  assert.deepEqual(preferredEncodings("*"), ["br", "gzip"]);
  assert.deepEqual(preferredEncodings("*, br;q=0"), ["gzip"]);
  assert.deepEqual(preferredEncodings(""), []);
  assert.deepEqual(preferredEncodings(undefined), []);
  assert.deepEqual(preferredEncodings("identity"), []);
});

test("precompress writes .br and .gz for compressible build files only, and only when they are smaller", async () => {
  assert.deepEqual([...COMPRESSIBLE].sort(), [".bin", ".css", ".glb", ".js", ".json", ".wasm"]);
  const dist = makeDist();
  try {
    const written = await precompressDir(dist);
    assert.ok(existsSync(join(dist, "slice", "square.glb.br")) && existsSync(join(dist, "slice", "square.glb.gz")));
    assert.ok(existsSync(join(dist, "assets", "index-abc123.js.br")));
    assert.equal(existsSync(join(dist, "photo.png.br")), false, "images are already compressed");
    assert.equal(existsSync(join(dist, "tiny.json.br")), false, "files under the size floor are left alone");
    assert.deepEqual(brotliDecompressSync(readFileSync(join(dist, "slice", "square.glb.br"))), GLB);
    assert.deepEqual(gunzipSync(readFileSync(join(dist, "slice", "square.glb.gz"))), GLB);
    assert.ok(written.length >= 4);
    // A second run skips files whose compressed copies are current.
    assert.deepEqual(await precompressDir(dist), []);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("a client that accepts br gets the brotli file with Content-Encoding, Vary and the decoded length", async () => {
  await withServe(async ({ port }) => {
    const res = await get(port, "/slice/square.glb", { "accept-encoding": "gzip, deflate, br" });
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-encoding"], "br");
    assert.equal(res.headers.vary, "Accept-Encoding");
    assert.equal(res.headers["content-type"], "model/gltf-binary");
    assert.equal(res.headers["cache-control"], "no-cache", "GLBs keep revalidation");
    assert.equal(Number(res.headers["content-length"]), res.body.length);
    assert.ok(res.body.length < GLB.length);
    assert.equal(Number(res.headers["x-decoded-content-length"]), GLB.length);
    assert.deepEqual(brotliDecompressSync(res.body), GLB);
  });
});

test("gzip-only clients get gzip; clients without Accept-Encoding get the original bytes, still with Vary", async () => {
  await withServe(async ({ port }) => {
    const gz = await get(port, "/slice/square.glb", { "accept-encoding": "gzip" });
    assert.equal(gz.headers["content-encoding"], "gzip");
    assert.deepEqual(gunzipSync(gz.body), GLB);
    const plain = await get(port, "/slice/square.glb");
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.equal(plain.headers.vary, "Accept-Encoding");
    assert.deepEqual(plain.body, GLB);
  });
});

test("each encoding has its own ETag, and revalidating with it answers 304", async () => {
  await withServe(async ({ port }) => {
    const br = await get(port, "/slice/square.glb", { "accept-encoding": "br" });
    const plain = await get(port, "/slice/square.glb");
    assert.notEqual(br.headers.etag, plain.headers.etag);
    const again = await get(port, "/slice/square.glb", { "accept-encoding": "br", "if-none-match": br.headers.etag });
    assert.equal(again.status, 304);
    assert.equal(again.headers.vary, "Accept-Encoding");
    assert.equal(again.headers["content-encoding"], "br");
    assert.equal(again.body.length, 0);
    // The identity ETag does not validate the brotli representation.
    const mismatch = await get(port, "/slice/square.glb", { "accept-encoding": "br", "if-none-match": plain.headers.etag });
    assert.equal(mismatch.status, 200);
  });
});

test("hashed /assets/ files are immutable when compressed too; HEAD sends headers only", async () => {
  await withServe(async ({ port }) => {
    const res = await get(port, "/assets/index-abc123.js", { "accept-encoding": "br" });
    assert.equal(res.headers["content-encoding"], "br");
    assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(res.headers["content-type"], "text/javascript; charset=utf-8");
    const head = await get(port, "/assets/index-abc123.js", { "accept-encoding": "br" }, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.headers["content-encoding"], "br");
    assert.equal(head.body.length, 0);
  });
});

test("a compressed copy older than its source is ignored, so a stale build is never served", async () => {
  await withServe(async ({ port, dist }) => {
    const source = join(dist, "slice", "square.glb");
    const later = new Date(statSync(source).mtimeMs + 60_000);
    utimesSync(source, later, later);
    const res = await get(port, "/slice/square.glb", { "accept-encoding": "br" });
    assert.equal(res.headers["content-encoding"], undefined);
    assert.deepEqual(res.body, GLB);
  });
});

test("without precompressed files the server still serves the original", async () => {
  await withServe(async ({ port }) => {
    const res = await get(port, "/slice/square.glb", { "accept-encoding": "br, gzip" });
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-encoding"], undefined);
    assert.deepEqual(res.body, GLB);
  }, { compress: false });
});

test("install.sh precompresses the built client right after the build", () => {
  // The build and the precompress step live in deploy_build (scripts/deploy/lib.sh), which install.sh calls.
  assert.match(INSTALL, /^deploy_build "\$CHECKOUT"$/m, "install.sh runs deploy_build");
  const body = DEPLOY_LIB.slice(DEPLOY_LIB.indexOf("deploy_build() {"));
  const fnEnd = body.indexOf("\n}\n");
  const fn = body.slice(0, fnEnd);
  const build = fn.indexOf("vite build");
  const compress = fn.indexOf("precompress.mjs\" \"$checkout/app/dist\"");
  assert.ok(build > 0 && compress > build, "precompress runs after vite build inside deploy_build");
});
