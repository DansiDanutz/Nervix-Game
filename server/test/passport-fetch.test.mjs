/**
 * SSRF-guarded website proof (src/passport-fetch.mjs, plan 7A, threat T21).
 * The resolver and the transport are injected: no real DNS or internet.
 * The real https transport is exercised only against a local TLS server.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { probeHomepage, probeDnsTxt, verifyWebsite, hasMetaToken, txtHasToken, httpsTransport } from "../src/passport-fetch.mjs";

const TOKEN = "0123456789abcdef0123456789abcdef";
const ORIGIN = "https://shop.example.com";
const PUBLIC = "93.184.216.34";
const FAST = Object.freeze({ fetchTimeoutMs: 300, dnsTimeoutMs: 200, bodyCapBytes: 1024, maxRedirects: 3 });
const META = `<html><head><meta name="nervix-verify" content="${TOKEN}"></head><body>hi</body></html>`;

const at = (address) => [{ address, family: address.includes(":") ? 6 : 4 }];

/** A lookup that answers from `answers` in order (the last answer repeats) and counts its calls. */
function lookupOf(...answers) {
  const calls = [];
  const lookup = async (host) => {
    calls.push(host);
    return answers[Math.min(calls.length - 1, answers.length - 1)];
  };
  return { lookup, calls };
}

async function* chunks(list) {
  for (const c of list) yield Buffer.from(c);
}

/** A transport that serves `pages` in order and records each request; it connects to the address it was given. */
function transportOf(...pages) {
  const calls = [];
  const transport = async ({ url, address }) => {
    calls.push({ url: url.href, address });
    const page = pages[Math.min(calls.length - 1, pages.length - 1)];
    return { status: page.status ?? 200, headers: page.headers ?? {}, body: page.body ?? chunks([page.html ?? ""]), remoteAddress: page.remoteAddress ?? address };
  };
  return { transport, calls };
}

const probe = (deps, { origin = ORIGIN, token = TOKEN, limits = FAST } = {}) => probeHomepage({ origin, token }, { ...deps, limits });

test("the homepage meta tag with the passport's token verifies, through the pinned address", async () => {
  const { lookup, calls: lookups } = lookupOf(at(PUBLIC));
  const { transport, calls } = transportOf({ html: META });
  const r = await probe({ lookup, transport });
  assert.deepEqual([r.ok, r.method], [true, "meta_tag"]);
  assert.deepEqual(lookups, ["shop.example.com"]);
  assert.deepEqual(calls, [{ url: "https://shop.example.com/", address: PUBLIC }]);
});

test("a meta tag with another token fails as token_mismatch", async () => {
  const { lookup } = lookupOf(at(PUBLIC));
  const { transport } = transportOf({ html: META.replace(TOKEN, "f".repeat(32)) });
  const r = await probe({ lookup, transport });
  assert.deepEqual([r.ok, r.detail.reason], [false, "token_mismatch"]);
});

for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "169.254.169.254", "10.0.0.1", "10.255.1.2", "192.168.1.10", "fd00:ec2::254", "0.0.0.0"]) {
  test(`a name resolving to ${address} is refused before any connection`, async () => {
    const { lookup } = lookupOf(at(address));
    const { transport, calls } = transportOf({ html: META });
    const r = await probe({ lookup, transport });
    assert.deepEqual([r.ok, r.detail.reason], [false, "private_address"]);
    assert.equal(calls.length, 0);
  });
}

test("a name with one public and one private address is refused (no picking the safe one)", async () => {
  const { lookup } = lookupOf([...at(PUBLIC), ...at("127.0.0.1")]);
  const { transport, calls } = transportOf({ html: META });
  assert.equal((await probe({ lookup, transport })).detail.reason, "private_address");
  assert.equal(calls.length, 0);
});

test("DNS rebinding: the resolver answers public then private; the connection uses the checked address, and the next hop is re-checked", async () => {
  const { lookup, calls: lookups } = lookupOf(at(PUBLIC), at("127.0.0.1"));
  const { transport, calls } = transportOf({ status: 302, headers: { location: "/home" } }, { html: META });
  const r = await probe({ lookup, transport });
  assert.deepEqual([r.ok, r.detail.reason], [false, "private_address"]);
  assert.deepEqual(calls, [{ url: "https://shop.example.com/", address: PUBLIC }]);
  assert.equal(lookups.length, 2);
});

test("a socket that ends up somewhere other than the checked address is refused (checked again on connect)", async () => {
  const { lookup } = lookupOf(at(PUBLIC));
  const { transport } = transportOf({ html: META, remoteAddress: "127.0.0.1" });
  assert.equal((await probe({ lookup, transport })).detail.reason, "connect_mismatch");
  const mapped = transportOf({ html: META, remoteAddress: `::ffff:${PUBLIC}` });
  assert.equal((await probe({ lookup, transport: mapped.transport })).ok, true);
});

for (const location of ["https://evil.example.net/", "https://127.0.0.1/", "http://shop.example.com/", "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd", "data:text/html,hi", "https://shop.example.com:8443/", "//evil.example.net/x"]) {
  test(`a redirect to ${location} is refused without a second request`, async () => {
    const { lookup } = lookupOf(at(PUBLIC));
    const { transport, calls } = transportOf({ status: 301, headers: { location } }, { html: META });
    const r = await probe({ lookup, transport });
    assert.deepEqual([r.ok, r.detail.reason], [false, "redirect_cross_origin"]);
    assert.equal(calls.length, 1);
  });
}

test("same-origin redirects are followed and re-resolved, up to the limit", async () => {
  const { lookup, calls: lookups } = lookupOf(at(PUBLIC));
  const ok = transportOf({ status: 302, headers: { location: "/en/" } }, { html: META });
  assert.equal((await probe({ lookup, transport: ok.transport })).ok, true);
  assert.deepEqual(ok.calls.map((c) => c.url), ["https://shop.example.com/", "https://shop.example.com/en/"]);
  assert.equal(lookups.length, 2);
  const loop = transportOf({ status: 302, headers: { location: "/again" } });
  assert.equal((await probe({ lookup, transport: loop.transport })).detail.reason, "too_many_redirects");
  assert.equal(loop.calls.length, FAST.maxRedirects + 1);
  const bare = transportOf({ status: 302, headers: {} });
  assert.equal((await probe({ lookup, transport: bare.transport })).detail.reason, "bad_redirect");
});

test("a huge body is read only up to the cap, and a token past the cap does not count", async () => {
  const { lookup } = lookupOf(at(PUBLIC));
  let pulled = 0;
  async function* endless() {
    for (;;) {
      pulled += 1;
      yield Buffer.alloc(512, 0x61);
    }
  }
  const { transport } = transportOf({ body: endless() });
  const r = await probe({ lookup, transport });
  assert.deepEqual([r.ok, r.detail.reason, r.detail.truncated], [false, "token_mismatch", true]);
  assert.ok(pulled <= 3, `pulled ${pulled} chunks`);
  const late = transportOf({ html: `${"x".repeat(FAST.bodyCapBytes)}${META}` });
  assert.equal((await probe({ lookup, transport: late.transport })).ok, false);
});

test("a slow body (slowloris) hits the hard timeout", async () => {
  const { lookup } = lookupOf(at(PUBLIC));
  async function* slow() {
    yield Buffer.from("<html>");
    await new Promise(() => {}); // never sends the rest
  }
  const { transport } = transportOf({ body: slow() });
  const started = Date.now();
  const r = await probe({ lookup, transport });
  assert.deepEqual([r.ok, r.detail.reason], [false, "timeout"]);
  assert.ok(Date.now() - started < FAST.fetchTimeoutMs * 4, "returned promptly");
});

test("slow response headers, a hung resolver and a failing resolver each fail closed", async () => {
  const hungTransport = async () => new Promise(() => {});
  assert.equal((await probe({ lookup: lookupOf(at(PUBLIC)).lookup, transport: hungTransport })).detail.reason, "timeout");
  assert.equal((await probe({ lookup: () => new Promise(() => {}), transport: hungTransport })).detail.reason, "timeout");
  const failing = async () => {
    throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
  };
  assert.equal((await probe({ lookup: failing, transport: hungTransport })).detail.reason, "dns_failed");
  assert.equal((await probe({ lookup: lookupOf([]).lookup, transport: hungTransport })).detail.reason, "dns_failed");
  const throwing = async () => {
    throw new Error("socket hang up");
  };
  assert.equal((await probe({ lookup: lookupOf(at(PUBLIC)).lookup, transport: throwing })).detail.reason, "fetch_failed");
});

test("a non-200 homepage fails", async () => {
  const { transport } = transportOf({ status: 500, html: META });
  assert.equal((await probe({ lookup: lookupOf(at(PUBLIC)).lookup, transport })).detail.reason, "http_status");
});

test("an origin that is not normalised https is refused before DNS", async () => {
  const { lookup, calls } = lookupOf(at(PUBLIC));
  for (const origin of ["http://shop.example.com", "https://127.0.0.1", "file:///etc/passwd"]) {
    assert.equal((await probe({ lookup, transport: transportOf({ html: META }).transport }, { origin })).detail.reason, "invalid_origin");
  }
  assert.equal(calls.length, 0);
});

test("meta tag parsing: attribute order, quotes and case vary; the exact token is required", () => {
  assert.ok(hasMetaToken(`<META content='${TOKEN}' NAME="Nervix-Verify" />`, TOKEN));
  assert.ok(hasMetaToken(`<meta name=nervix-verify content=${TOKEN}>`, TOKEN));
  assert.ok(!hasMetaToken(`<meta name="nervix-verify" content="${TOKEN}x">`, TOKEN));
  assert.ok(!hasMetaToken(`<meta name="other" content="${TOKEN}">`, TOKEN));
  assert.ok(!hasMetaToken(`<!-- nervix-verify ${TOKEN} -->`, TOKEN));
  assert.ok(!hasMetaToken(META, ""));
});

test("meta tag: only a real element in the head counts, never text a third party could plant", () => {
  const tag = `<meta name="nervix-verify" content="${TOKEN}">`;
  assert.ok(hasMetaToken(`<html><head><title>Shop</title>${tag}</head><body></body></html>`, TOKEN));
  const planted = [
    `<html><head><!-- ${tag} --></head></html>`,
    `<html><head><script>var s = '${tag}';</script></head></html>`,
    `<html><head><style>/* ${tag} */</style></head></html>`,
    `<html><head><title>${tag}</title></head></html>`,
    `<html><head><noscript>${tag}</noscript></head></html>`,
    `<html><head><template>${tag}</template></head></html>`,
    `<html><head></head><body><textarea>${tag}</textarea></body></html>`,
    `<html><head></head><body><p>${tag}</p></body></html>`,
    `<html><head><script>unclosed ${tag}`,
    `<html><head><!-- unclosed ${tag}`,
  ];
  for (const html of planted) assert.ok(!hasMetaToken(html, TOKEN), html);
  assert.ok(hasMetaToken(`<head><script>x()</script><!-- c -->${tag}</head>`, TOKEN), "after a closed script and comment");
});

test("DNS TXT at _nervix.<host> with nervix-verify=<token> verifies; chunked records are joined", async () => {
  const names = [];
  const resolveTxt = async (name) => {
    names.push(name);
    return [["v=spf1 -all"], ["nervix-verify=", TOKEN]];
  };
  const r = await probeDnsTxt({ origin: ORIGIN, token: TOKEN }, { resolveTxt, limits: FAST });
  assert.deepEqual([r.ok, r.method], [true, "dns_txt"]);
  assert.deepEqual(names, ["_nervix.shop.example.com"]);
});

test("DNS TXT with the wrong token, no record, or a hung resolver fails", async () => {
  const wrong = async () => [[`nervix-verify=${"f".repeat(32)}`]];
  assert.equal((await probeDnsTxt({ origin: ORIGIN, token: TOKEN }, { resolveTxt: wrong, limits: FAST })).detail.reason, "token_mismatch");
  const none = async () => {
    throw Object.assign(new Error("queryTxt ENODATA"), { code: "ENODATA" });
  };
  assert.equal((await probeDnsTxt({ origin: ORIGIN, token: TOKEN }, { resolveTxt: none, limits: FAST })).detail.reason, "dns_txt_not_found");
  const hung = () => new Promise(() => {});
  assert.equal((await probeDnsTxt({ origin: ORIGIN, token: TOKEN }, { resolveTxt: hung, limits: FAST })).detail.reason, "timeout");
  assert.ok(!txtHasToken([[`nervix-verify=${TOKEN} extra`]], TOKEN));
  assert.ok(txtHasToken([[` nervix-verify=${TOKEN} `]], TOKEN));
});

test("verifyWebsite tries DNS TXT first and fetches the homepage only when DNS does not verify", async () => {
  const fetches = transportOf({ html: META });
  const dnsOk = await verifyWebsite({ origin: ORIGIN, token: TOKEN }, {
    resolveTxt: async () => [[`nervix-verify=${TOKEN}`]], lookup: lookupOf(at(PUBLIC)).lookup, transport: fetches.transport, limits: FAST,
  });
  assert.deepEqual([dnsOk.ok, dnsOk.method, fetches.calls.length], [true, "dns_txt", 0]);
  const meta = await verifyWebsite({ origin: ORIGIN, token: TOKEN }, {
    resolveTxt: async () => [], lookup: lookupOf(at(PUBLIC)).lookup, transport: fetches.transport, limits: FAST,
  });
  assert.deepEqual([meta.ok, meta.method, fetches.calls.length], [true, "meta_tag", 1]);
  const neither = await verifyWebsite({ origin: ORIGIN, token: TOKEN }, {
    resolveTxt: async () => [], lookup: lookupOf(at("127.0.0.1")).lookup, transport: fetches.transport, limits: FAST,
  });
  assert.deepEqual([neither.ok, neither.detail.dnsTxt, neither.detail.metaTag], [false, "token_mismatch", "private_address"]);
});

// ---------- the real transport, against a local TLS server ----------

function selfSignedCert(dir) {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=shop.example.com",
    "-addext", "subjectAltName=DNS:shop.example.com", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "pipe" });
  return { key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) };
}

let opensslOk = true;
try {
  execFileSync("openssl", ["version"], { stdio: "pipe" });
} catch {
  opensslOk = false;
}

test("httpsTransport connects to the pinned address (no DNS), sends the site's Host and SNI, no cookies, identity encoding", { skip: opensslOk ? false : "openssl not available" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "passport-tls-"));
  const { key, cert } = selfSignedCert(dir);
  const seen = [];
  const server = createServer({ key, cert }, (req, res) => {
    seen.push({ host: req.headers.host, cookie: req.headers.cookie, encoding: req.headers["accept-encoding"], sni: req.socket.servername });
    if (req.url === "/slow") {
      res.write("<html>");
      return; // never ends
    }
    res.end(META);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const signal = AbortSignal.timeout(2000);
    const res = await httpsTransport({ url: new URL("https://shop.example.com/"), address: "127.0.0.1", family: 4, signal, port, ca: cert });
    let body = "";
    for await (const c of res.body) body += c;
    assert.deepEqual([res.status, res.remoteAddress, body], [200, "127.0.0.1", META]);
    assert.deepEqual(seen[0], { host: "shop.example.com", cookie: undefined, encoding: "identity", sni: "shop.example.com" });

    const abort = new AbortController();
    const slow = await httpsTransport({ url: new URL("https://shop.example.com/slow"), address: "127.0.0.1", family: 4, signal: abort.signal, port, ca: cert });
    setTimeout(() => abort.abort(), 100);
    await assert.rejects(async () => {
      for await (const _ of slow.body) { /* drain until aborted */ }
    });
    await assert.rejects(httpsTransport({ url: new URL("https://other.example.com/"), address: "127.0.0.1", family: 4, signal, port, ca: cert }), /altnames|certificate/i);
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
