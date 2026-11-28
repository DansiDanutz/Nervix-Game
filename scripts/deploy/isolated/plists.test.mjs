/**
 * The LaunchDaemon templates, rendered with the production values
 * install-isolated.sh passes, then checked with plutil -lint and structurally.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseValues, renderAll, renderTemplate } from "./render-plists.mjs";

const TEMPLATES = join(import.meta.dirname, "launchd");
const PREFIX = "/usr/local/nervix-demo";
const NODE_BIN = "/opt/homebrew/Cellar/node/26.13.0_2/bin/node";
const PG_BIN = "/opt/homebrew/Cellar/postgresql@16/16.15_1/bin/postgres";
const VALUES = Object.freeze({
  CURRENT: `${PREFIX}/current`, RELEASES: `${PREFIX}/releases`, STATE: `${PREFIX}/state`, ENV_DIR: `${PREFIX}/env`,
  NODE_BIN, PG_BIN, BREW: "/opt/homebrew", API_PORT: "28810", WEB_PORT: "28811",
  DEMO_USER: "_nervixdemo", DEMO_GROUP: "_nervixdemo", PG_SOCKET: `${PREFIX}/state/pgsock/.s.PGSQL.5433`,
});
const LABELS = Object.freeze(["com.nervix.world.demo-api", "com.nervix.world.demo-pg", "com.nervix.world.demo-web"]);

/** The value following each "-D" in a sandbox-exec argument list, as an object. */
function sandboxParams(args) {
  const params = {};
  args.forEach((a, i) => {
    if (args[i - 1] === "-D") {
      const at = a.indexOf("=");
      params[a.slice(0, at)] = a.slice(at + 1);
    }
  });
  return params;
}

describe("LaunchDaemon plists", () => {
  let out;
  let plists;

  before(async () => {
    out = mkdtempSync("/private/tmp/nxiso-plist-");
    await renderAll(TEMPLATES, out, VALUES);
    plists = Object.fromEntries(LABELS.map((label) => {
      const file = join(out, `${label}.plist`);
      return [label, { file, data: JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" })) }];
    }));
  });

  after(() => rmSync(out, { recursive: true, force: true }));

  test("every rendered plist passes plutil -lint and has no placeholder left", () => {
    for (const { file } of Object.values(plists)) {
      const lint = spawnSync("plutil", ["-lint", file], { encoding: "utf8" });
      assert.equal(lint.status, 0, lint.stdout + lint.stderr);
      assert.doesNotMatch(readFileSync(file, "utf8"), /@[A-Z_]+@/);
    }
  });

  test("each daemon runs as _nervixdemo, kept alive, logging into state/logs, with umask 077", () => {
    for (const [label, { data }] of Object.entries(plists)) {
      assert.equal(data.Label, label);
      assert.equal(data.UserName, "_nervixdemo", label);
      assert.equal(data.GroupName, "_nervixdemo", label);
      assert.equal(data.KeepAlive, true, label);
      assert.equal(data.RunAtLoad, true, label);
      assert.equal(data.Umask, 0o077, label);
      assert.ok(data.StandardOutPath.startsWith(`${PREFIX}/state/logs/`), label);
      assert.ok(data.StandardErrorPath.startsWith(`${PREFIX}/state/logs/`), label);
      assert.equal(data.ProgramArguments[0], "/usr/bin/sandbox-exec", label);
      assert.equal(data.ProgramArguments[1], "-f", label);
    }
  });

  test("api and web: sandboxed node with the demo ports, env file, and a launcher wait", () => {
    const expectations = {
      "com.nervix.world.demo-api": { env: "api.env", wait: `unix:${VALUES.PG_SOCKET}`, entry: `${PREFIX}/current/server/src/index.mjs` },
      "com.nervix.world.demo-web": { env: "web.env", wait: "tcp:127.0.0.1:28810", entry: `${PREFIX}/current/scripts/deploy/serve.mjs` },
    };
    for (const [label, want] of Object.entries(expectations)) {
      const args = plists[label].data.ProgramArguments;
      assert.equal(args[2], `${PREFIX}/current/nervix-demo.sb`, label);
      assert.deepEqual(sandboxParams(args), {
        RELEASES: `${PREFIX}/releases`, CURRENT: `${PREFIX}/current`, STATE: `${PREFIX}/state`, ENV_DIR: `${PREFIX}/env`,
        NODE_BIN, BREW: "/opt/homebrew", API_PORT: "28810", WEB_PORT: "28811",
      }, label);
      // After the -D pairs: node itself (the only binary the profile may exec), then its arguments.
      const nodeAt = args.indexOf(NODE_BIN, 3);
      assert.ok(nodeAt > 0 && args[nodeAt - 2] === "-D", `${label}: node follows the sandbox parameters`);
      assert.deepEqual(args.slice(nodeAt + 1), [`--env-file=${PREFIX}/env/${want.env}`, `${PREFIX}/current/launcher.mjs`, "--wait", want.wait, "--", want.entry], label);
      assert.deepEqual(plists[label].data.EnvironmentVariables, {
        HOME: `${PREFIX}/state/runtime`, OPENSSL_CONF: `${PREFIX}/current/openssl.cnf`, SSL_CERT_FILE: "/opt/homebrew/etc/ca-certificates/cert.pem",
      }, label);
      assert.ok(!JSON.stringify(plists[label].data).match(/\/Users\//), `${label} references nothing under /Users`);
    }
  });

  test("pg: sandboxed postgres on its own data dir, with a locale (no multithreaded postmaster)", () => {
    const { data } = plists["com.nervix.world.demo-pg"];
    assert.deepEqual(data.ProgramArguments, [
      "/usr/bin/sandbox-exec", "-f", `${PREFIX}/current/nervix-demo-pg.sb`,
      "-D", `STATE=${PREFIX}/state`, "-D", `PG_BIN=${PG_BIN}`, "-D", "BREW=/opt/homebrew",
      PG_BIN, "-D", `${PREFIX}/state/pgdata`,
    ]);
    assert.equal(data.EnvironmentVariables.LC_ALL, "en_US.UTF-8");
    assert.ok(data.ExitTimeOut >= 30);
  });

  test("pf: a root job (no sandbox, no UserName) that (re)loads the anchor at boot and every few minutes, logging outside state/", () => {
    const file = join(out, "com.nervix.world.demo-pf.plist");
    assert.equal(spawnSync("plutil", ["-lint", file]).status, 0);
    const data = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" }));
    assert.equal(data.Label, "com.nervix.world.demo-pf");
    assert.deepEqual(data.ProgramArguments, ["/bin/bash", `${PREFIX}/current/pf-anchor.sh`, "load"]);
    assert.equal(data.UserName, undefined);
    assert.equal(data.RunAtLoad, true);
    assert.ok(data.StartInterval >= 60 && data.StartInterval <= 900);
    assert.equal(data.KeepAlive, undefined);
    // Root never writes into the demo-owned state/ (a planted symlink would redirect it).
    for (const path of [data.StandardOutPath, data.StandardErrorPath]) assert.ok(path.startsWith("/var/log/"), path);
  });

  test("no plist names the shared cluster's socket or port", () => {
    for (const { file } of Object.values(plists)) assert.doesNotMatch(readFileSync(file, "utf8"), /5432|\/tmp\/\.s\.PGSQL/);
  });

  test("the renderer refuses missing, unused and XML-unsafe values", async () => {
    assert.throws(() => renderTemplate("<string>@A@ @B@</string>", { A: "1" }), /no value for B/);
    assert.throws(() => parseValues(["X=a&b"]), /cannot go into a plist/);
    assert.throws(() => parseValues(["lower=1"]), /bad KEY=VALUE/);
    const dir = mkdtempSync("/private/tmp/nxiso-plist-");
    try {
      await assert.rejects(renderAll(TEMPLATES, dir, { ...VALUES, EXTRA: "1" }), /not used by any template: EXTRA/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
