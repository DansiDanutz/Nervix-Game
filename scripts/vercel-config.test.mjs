/**
 * The Vercel front-end config renderer (scripts/deploy/vercel-config.mjs):
 * app/vercel.json keeps a placeholder API origin so the public repo never
 * names the Funnel host; the renderer swaps in the real origin for upload.
 *
 * Run: node --test scripts/*.test.mjs
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  API_ORIGIN_ENV,
  API_ORIGIN_PLACEHOLDER,
  VercelConfigError,
  parseApiOrigin,
  renderVercelConfig,
} from "./deploy/vercel-config.mjs";

const SCRIPT = fileURLToPath(new URL("./deploy/vercel-config.mjs", import.meta.url));
const REPO_CONFIG = JSON.parse(readFileSync(new URL("../app/vercel.json", import.meta.url), "utf8"));
const ORIGIN = "https://api.example.test:10000";

const tempDirs = [];
after(() => { for (const d of tempDirs) rmSync(d, { recursive: true, force: true }); });

function distDir({ withIndex = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "vercel-config-"));
  tempDirs.push(dir);
  if (withIndex) writeFileSync(join(dir, "index.html"), "<!doctype html>");
  return dir;
}

test("the API origin must be a bare https origin", () => {
  assert.equal(parseApiOrigin("https://api.example.test:10000"), ORIGIN);
  assert.equal(parseApiOrigin("https://api.example.test/"), "https://api.example.test");
  for (const bad of [undefined, "", "api.example.test", "http://api.example.test", "https://api.example.test/api",
    "https://api.example.test?x=1", "https://u:p@api.example.test", API_ORIGIN_PLACEHOLDER]) {
    assert.throws(() => parseApiOrigin(bad), VercelConfigError, String(bad));
  }
});

test("the error names the variable, never the value given", () => {
  assert.throws(() => parseApiOrigin("http://secret-host.example"), (err) =>
    err instanceof VercelConfigError && err.message.includes(API_ORIGIN_ENV) && !err.message.includes("secret-host"));
});

test("rendering points the /api rewrite at the real origin and drops build-only keys", () => {
  const rendered = renderVercelConfig(REPO_CONFIG, ORIGIN);
  const api = rendered.rewrites.find((r) => r.source === "/api/:path*");
  assert.equal(api.destination, `${ORIGIN}/api/:path*`);
  assert.equal(rendered.framework, undefined);
  assert.equal(rendered.outputDirectory, undefined);
  assert.deepEqual(rendered.headers, REPO_CONFIG.headers);
  assert.equal(JSON.stringify(rendered).includes(API_ORIGIN_PLACEHOLDER), false);
});

test("rendering keeps the /api rewrite ahead of the SPA fallback and leaves the input untouched", () => {
  const before = JSON.stringify(REPO_CONFIG);
  const rendered = renderVercelConfig(REPO_CONFIG, ORIGIN);
  const apiIndex = rendered.rewrites.findIndex((r) => r.source === "/api/:path*");
  const spaIndex = rendered.rewrites.findIndex((r) => r.destination === "/index.html");
  assert.ok(apiIndex >= 0 && apiIndex < spaIndex);
  assert.equal(JSON.stringify(REPO_CONFIG), before);
});

test("a config without the placeholder rewrite is refused", () => {
  const withoutApi = { ...REPO_CONFIG, rewrites: REPO_CONFIG.rewrites.filter((r) => r.source !== "/api/:path*") };
  assert.throws(() => renderVercelConfig(withoutApi, ORIGIN), VercelConfigError);
});

test("the CLI writes vercel.json into a built client directory", () => {
  const dir = distDir();
  execFileSync(process.execPath, [SCRIPT, dir], { env: { ...process.env, [API_ORIGIN_ENV]: ORIGIN }, stdio: "pipe" });
  const written = JSON.parse(readFileSync(join(dir, "vercel.json"), "utf8"));
  assert.equal(written.rewrites.find((r) => r.source === "/api/:path*").destination, `${ORIGIN}/api/:path*`);
});

test("the CLI refuses a missing origin or a directory that is not a built client", () => {
  const run = (dir, env) => execFileSync(process.execPath, [SCRIPT, dir], { env, stdio: "pipe" });
  const env = { ...process.env };
  delete env[API_ORIGIN_ENV];
  assert.throws(() => run(distDir(), env));
  assert.throws(() => run(distDir({ withIndex: false }), { ...env, [API_ORIGIN_ENV]: ORIGIN }));
});
