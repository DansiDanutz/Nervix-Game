import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

interface HeaderRule {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

interface RewriteRule {
  source: string;
  destination: string;
}

interface VercelConfig {
  framework?: string;
  outputDirectory?: string;
  headers: HeaderRule[];
  rewrites: RewriteRule[];
}

const raw = readFileSync(new URL("../vercel.json", import.meta.url), "utf8");
const config = JSON.parse(raw) as VercelConfig;

function headerMap(source: string): Map<string, string> {
  const rule = config.headers.find((r) => r.source === source);
  assert.ok(rule, `missing headers rule for ${source}`);
  return new Map(rule.headers.map((h) => [h.key.toLowerCase(), h.value]));
}

test("vercel.json sets Vite output and never hardcodes private Funnel hosts or wildcard ACAO", () => {
  assert.equal(config.framework, "vite");
  assert.equal(config.outputDirectory, "dist");
  assert.doesNotMatch(raw, /\.ts\.net\b/i);
  assert.doesNotMatch(raw, /access-control-allow-origin/i);
});

test("vercel.json global security headers match public-demo hardening", () => {
  const global = headerMap("/(.*)");
  const csp = global.get("content-security-policy") ?? "";
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(csp, /img-src 'self' data: blob:/);
  assert.match(csp, /worker-src 'self' blob:/);
  assert.match(csp, /frame-src https:;/); // merchant sites inside their houses
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);

  assert.equal(global.get("cross-origin-opener-policy"), "same-origin");
  assert.equal(global.get("permissions-policy"), "camera=(), microphone=(), geolocation=(), payment=()");
  assert.equal(global.get("strict-transport-security"), "max-age=63072000; includeSubDomains; preload");
  assert.equal(global.get("x-content-type-options"), "nosniff");
  assert.equal(global.get("x-frame-options"), "DENY");
  assert.equal(global.get("referrer-policy"), "no-referrer");
});

test("vercel.json sets expected Cache-Control policies by path prefix", () => {
  assert.equal(headerMap("/assets/(.*)").get("cache-control"), "public, max-age=31536000, immutable");
  assert.match(headerMap("/showcase/(.*)").get("cache-control") ?? "", /^public, max-age=\d+/);
  assert.match(headerMap("/slice/(.*)").get("cache-control") ?? "", /^public, max-age=\d+/);
  assert.match(headerMap("/kits/(.*)").get("cache-control") ?? "", /^public, max-age=\d+/);
  assert.equal(headerMap("/api/(.*)").get("cache-control"), "private, no-store");
});

test("vercel.json proxies /api to a placeholder origin, ahead of the SPA fallback", () => {
  const apiIndex = config.rewrites.findIndex((r) => r.source === "/api/:path*");
  const spaIndex = config.rewrites.findIndex((r) => r.destination === "/index.html");
  assert.ok(apiIndex >= 0, "missing /api rewrite");
  assert.ok(apiIndex < spaIndex, "/api rewrite must come before the SPA fallback");
  // .invalid never resolves: an unrendered upload fails closed instead of proxying anywhere.
  assert.equal(config.rewrites[apiIndex].destination, "https://nervix-api-origin.invalid/api/:path*");
});

test("vercel.json SPA fallback rewrite preserves static, API, presence, and metadata paths", () => {
  const spa = config.rewrites.find((r) => r.destination === "/index.html");
  assert.ok(spa, "missing SPA fallback rewrite to /index.html");
  const pattern = new RegExp(`^${spa.source}$`);

  for (const path of ["/", "/world", "/plaza/1", "/merchant/openpoker", "/api-docs", "/assets-guide"]) {
    assert.equal(pattern.test(path), true, `expected SPA fallback to match ${path}`);
  }
  for (const excluded of [
    "/api",
    "/api/health",
    "/api/me",
    "/assets",
    "/assets/index-abc.js",
    "/slice",
    "/slice/nervix_arrival_square.glb",
    "/showcase",
    "/showcase/plaza-hero.webp",
    "/kits",
    "/kits/av2/a15_traveler.glb",
    "/presence",
    "/favicon.ico",
    "/favicon.svg",
    "/robots.txt",
    "/sitemap.xml",
  ]) {
    assert.equal(pattern.test(excluded), false, `expected SPA fallback NOT to swallow ${excluded}`);
  }
});
