/**
 * The public demo origin (scripts/deploy/public-origin.mjs): the installers
 * ask the machine's own Tailscale for its Funnel name instead of carrying a
 * hostname in this public repository. NERVIX_PUBLIC_ORIGIN overrides it.
 *
 * Run: node --test scripts/*.test.mjs
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  PUBLIC_ORIGIN_ENV,
  PublicOriginError,
  originFromTailscaleStatus,
  parseHttpsOrigin,
} from "./deploy/public-origin.mjs";

const SCRIPT = fileURLToPath(new URL("./deploy/public-origin.mjs", import.meta.url));
const status = (dnsName) => JSON.stringify({ Self: { DNSName: dnsName } });

const tempDirs = [];
after(() => { for (const d of tempDirs) rmSync(d, { recursive: true, force: true }); });

/** A stand-in tailscale binary that prints `output` for `status --json`. */
function fakeTailscale(output, exitCode = 0) {
  const dir = mkdtempSync(join(tmpdir(), "public-origin-"));
  tempDirs.push(dir);
  const bin = join(dir, "tailscale");
  writeFileSync(bin, `#!/bin/sh\n[ "$1 $2" = "status --json" ] || exit 9\ncat <<'JSON'\n${output}\nJSON\nexit ${exitCode}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

function run(args, env) {
  const base = { ...process.env };
  delete base[PUBLIC_ORIGIN_ENV];
  delete base.TAILSCALE_BIN;
  return execFileSync(process.execPath, [SCRIPT, ...args], { env: { ...base, ...env }, stdio: "pipe" }).toString().trim();
}

test("an https origin must be bare: scheme, host and port only", () => {
  assert.equal(parseHttpsOrigin("https://demo.example.test:10000", "X"), "https://demo.example.test:10000");
  assert.equal(parseHttpsOrigin("https://demo.example.test/", "X"), "https://demo.example.test");
  for (const bad of [undefined, "", "demo.example.test", "http://demo.example.test", "https://demo.example.test/api",
    "https://demo.example.test?a=1", "https://demo.example.test#x", "https://u:p@demo.example.test"]) {
    assert.throws(() => parseHttpsOrigin(bad, "X"), PublicOriginError, String(bad));
  }
});

test("errors name the variable, never the value given", () => {
  assert.throws(() => parseHttpsOrigin("http://hidden-host.example", "SOME_VAR"), (err) =>
    err instanceof PublicOriginError && err.message.includes("SOME_VAR") && !err.message.includes("hidden-host"));
});

test("the Funnel origin is the machine's Tailscale DNS name on the Funnel port", () => {
  assert.equal(originFromTailscaleStatus(status("box.tailnet-x.ts.net."), 10000), "https://box.tailnet-x.ts.net:10000");
  assert.equal(originFromTailscaleStatus(status("box.tailnet-x.ts.net"), 443), "https://box.tailnet-x.ts.net");
  for (const bad of ["not json", "{}", status(""), status("."), JSON.stringify({ Self: { DNSName: 7 } })]) {
    assert.throws(() => originFromTailscaleStatus(bad, 10000), PublicOriginError, bad);
  }
  assert.throws(() => originFromTailscaleStatus(status("box.tailnet-x.ts.net."), 0), PublicOriginError);
});

test("the CLI prints the origin from Tailscale", () => {
  const bin = fakeTailscale(status("box.tailnet-x.ts.net."));
  assert.equal(run(["10000"], { TAILSCALE_BIN: bin }), "https://box.tailnet-x.ts.net:10000");
});

test("NERVIX_PUBLIC_ORIGIN overrides Tailscale and is validated", () => {
  const bin = fakeTailscale("this would fail to parse");
  assert.equal(run(["10000"], { TAILSCALE_BIN: bin, [PUBLIC_ORIGIN_ENV]: "https://demo.example.test" }), "https://demo.example.test");
  assert.throws(() => run(["10000"], { TAILSCALE_BIN: bin, [PUBLIC_ORIGIN_ENV]: "http://demo.example.test" }));
});

test("the CLI fails when Tailscale fails, answers nonsense, or no port is given", () => {
  assert.throws(() => run(["10000"], { TAILSCALE_BIN: fakeTailscale(status("box.tailnet-x.ts.net."), 1) }));
  assert.throws(() => run(["10000"], { TAILSCALE_BIN: fakeTailscale("{}") }));
  assert.throws(() => run(["10000"], { TAILSCALE_BIN: "/nonexistent/tailscale" }));
  assert.throws(() => run([], { TAILSCALE_BIN: fakeTailscale(status("box.tailnet-x.ts.net.")) }));
});

// Real tailnet names are tail + 6 hex; short made-up ones (tail1234) in test fixtures are not hosts.
test("no tracked file names a tailnet host", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const grep = spawnSync("git", ["grep", "-n", "-I", "-E", "[a-z0-9-]+\\.tail[0-9a-f]{5,}\\.ts\\.net", "--", "."], { cwd: root, encoding: "utf8" });
  assert.equal(grep.status, 1, `git grep found tailnet hosts or failed:\n${grep.stdout}${grep.stderr}`);
});
