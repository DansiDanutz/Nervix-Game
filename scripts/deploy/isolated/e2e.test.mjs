/**
 * End to end, without root: the REAL server and serve.mjs from a staged
 * release, both under nervix-demo.sb through launcher.mjs (as the daemons run
 * them), against a sandboxed temp cluster with the migrations and the public
 * demo seed applied. Needs a built checkout (app/dist, server prod
 * node_modules) at a revision that has scripts/deploy/isolated:
 *
 *   NERVIX_ISO_BUILT_CHECKOUT=/abs/built/checkout node --test scripts/deploy/isolated/e2e.test.mjs
 *
 * Skipped when the variable is unset. Uses free ports, never 28810/28811.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderEnvFile } from "./env-file.mjs";
import {
  DEPLOY_DIR, freePort, makeRoot, nodeSandboxArgs, PG_BIN, PG_PORT, psql, removeRoot,
  serviceEnv, spawnSandboxedNode, startCluster, stopChild, waitFor,
} from "./helpers.mjs";

const CHECKOUT = process.env.NERVIX_ISO_BUILT_CHECKOUT;
const DB = "nervix_world_demo";
const skip = !CHECKOUT ? "set NERVIX_ISO_BUILT_CHECKOUT to a built checkout" : !PG_BIN ? "postgresql@16 is not installed" : false;

const get = async (url, init) => {
  const res = await fetch(url, init);
  return { status: res.status, body: await res.text() };
};

describe("isolated demo end to end (sandboxed API + web + Postgres)", { skip }, () => {
  let layout;
  let cluster;
  let api;
  let web;
  let ports;
  let webUrl;

  before(async () => {
    layout = makeRoot({ stageFrom: CHECKOUT });
    ports = { apiPort: await freePort(), webPort: await freePort() };
    webUrl = `http://127.0.0.1:${ports.webPort}`;
    cluster = await startCluster(layout);
    assert.equal(psql(layout, ["-d", "postgres", "-c", `CREATE DATABASE ${DB}`]).status, 0);

    // Migrations through the same lib.sh function the installers use.
    const migrate = spawnSync("bash", ["-c", 'set -euo pipefail; source "$1"; deploy_apply_migrations "$2" psql -h "$3" -p "$4" -d "$5"',
      "_", join(DEPLOY_DIR, "lib.sh"), layout.release, layout.pgsock, String(PG_PORT), DB], { encoding: "utf8" });
    assert.equal(migrate.status, 0, migrate.stderr);

    const databaseUrl = `postgres:///${DB}?host=${encodeURIComponent(layout.pgsock)}&port=${PG_PORT}`;
    // As install-isolated.sh writes them; OPENSSL_CONF comes from the process environment (serviceEnv, like the plists).
    const common = { NODE_ENV: "production", HOME: join(layout.state, "runtime"), USER: process.env.USER };
    writeFileSync(join(layout.env, "api.env"), renderEnvFile({ ...common, NERVIX_WORLD_PUBLIC_DEMO: "1", PORT: String(ports.apiPort), DATABASE_URL: databaseUrl, PRESENCE_ALLOWED_ORIGINS: webUrl }));
    writeFileSync(join(layout.env, "web.env"), renderEnvFile({ ...common, SERVE_PORT: String(ports.webPort), API_URL: `http://127.0.0.1:${ports.apiPort}`, DIST_DIR: join(layout.current, "app", "dist"), PUBLIC_ORIGIN: webUrl }));

    // The seed, sandboxed (install-isolated.sh runs it the same way).
    const seed = spawnSync("/usr/bin/sandbox-exec", [...nodeSandboxArgs(layout, ports), process.execPath,
      `--env-file=${join(layout.env, "api.env")}`, join(layout.release, "server", "seed", "public-demo.mjs")], { cwd: join(layout.release, "server"), env: serviceEnv(layout), encoding: "utf8", timeout: 60_000 });
    assert.equal(seed.status, 0, seed.stderr + seed.stdout);

    // Web first: its launcher must wait for the API.
    web = spawnSandboxedNode(layout, ports, [`--env-file=${join(layout.env, "web.env")}`, join(layout.current, "launcher.mjs"),
      "--wait", `tcp:127.0.0.1:${ports.apiPort}`, "--", join(layout.current, "scripts", "deploy", "serve.mjs")], { cwd: layout.current, env: {} });
    api = spawnSandboxedNode(layout, ports, [`--env-file=${join(layout.env, "api.env")}`, join(layout.current, "launcher.mjs"),
      "--wait", `unix:${layout.socket}`, "--", join(layout.current, "server", "src", "index.mjs")], { cwd: join(layout.current, "server"), env: {} });
    await waitFor(async () => (await get(`${webUrl}/api/health`).catch(() => ({ status: 0 }))).status === 200, "the web server to proxy /api/health", 30_000)
      .catch((error) => { throw new Error(`${error.message}\nAPI:\n${api.output()}\nWEB:\n${web.output()}`); });
  });

  after(async () => {
    await Promise.all([api && stopChild(api), web && stopChild(web)]);
    await cluster?.stop();
    if (layout) removeRoot(layout);
  });

  test("GET / serves the built client", async () => {
    const res = await get(`${webUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.body, /id="root"/);
  });

  test("the API health route answers, directly and through the proxy", async () => {
    const direct = await get(`http://127.0.0.1:${ports.apiPort}/health`);
    assert.equal(direct.status, 200);
    assert.equal(JSON.parse(direct.body).ok, true);
    const proxied = await get(`${webUrl}/api/health`);
    assert.equal(JSON.parse(proxied.body).ok, true);
    assert.match(api.output(), /publicDemo=true/);
  });

  test("a signup works and creates a public account in the demo cluster", async () => {
    const email = `e2e-${Date.now()}@example.com`;
    const res = await get(`${webUrl}/api/auth/signup`, {
      method: "POST",
      // tailscaled's Funnel proxy connects from loopback and names the client in X-Forwarded-For.
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
      body: JSON.stringify({ email, displayName: "E2E" }) });
    assert.equal(res.status, 200, res.body);
    const body = JSON.parse(res.body);
    assert.match(body.userId, /^usr_pub_/);
    assert.equal(psql(layout, ["-d", DB, "-c", `SELECT count(*) FROM users WHERE email = '${email}'`]).stdout.trim(), "1");
  });

  test("the installers' public demo health check passes against it", () => {
    const check = spawnSync("bash", ["-c", 'source "$1"; deploy_health_check "$2" "$3" 5', "_", join(DEPLOY_DIR, "lib.sh"), String(ports.apiPort), String(ports.webPort)], { encoding: "utf8" });
    assert.equal(check.status, 0, check.stdout + check.stderr);
    assert.match(check.stdout, /healthy: .*fixture sessions refused; orders disabled/);
  });
});
