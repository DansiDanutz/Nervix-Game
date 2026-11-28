/**
 * install-isolated.sh and rollback-isolated.sh, run for real without root
 * (harness.mjs: shimmed launchctl, sudo, pfctl, psql; a temp prefix): what
 * the recovery leaves behind when an install or a rollback fails partway.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { PG_BIN } from "./helpers.mjs";
import { LABELS, makeHarness } from "./harness.mjs";

const skip = PG_BIN ? false : "postgresql@16 is not installed";
const INSTALL = "install-isolated.sh";

// The backup/env-<stamp>/ directories a first-install recovery moved this run's env files into.
const envBackups = (hx) => readdirSync(hx.file("prefix/backup")).filter((n) => n.startsWith("env-"));

describe("install-isolated.sh recovery before the old services are stopped", { skip }, () => {
  test("upgrade, demo Postgres not ready: env files and the demo-pg plist come back, demo-pg is restarted on it, api/web are never stopped", async () => {
    const hx = await makeHarness({ upgrade: true });
    try {
      const oldPg = hx.read(`daemons/${LABELS.pg}.plist`);
      const result = await hx.run(INSTALL, [hx.checkout, "--skip-build"]);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /demo Postgres did not start/);
      assert.equal(hx.read("prefix/env/api.env"), "OLD_API='1'\n");
      assert.equal(hx.read("prefix/env/web.env"), "OLD_WEB='1'\n");
      assert.equal(hx.read(`daemons/${LABELS.pg}.plist`), oldPg);
      assert.ok(hx.loaded(`system/${LABELS.pg}`), "demo-pg is loaded again");
      assert.equal(hx.read(`launchd/system_${LABELS.pg}`), oldPg, "and runs the restored plist");
      const calls = hx.lines("launchctl.log");
      assert.ok(!calls.some((c) => /bootout system\/com\.nervix\.world\.demo-(api|web)/.test(c)), "the running API and web were not stopped");
      assert.equal(readlinkSync(hx.file("prefix/current")), "releases/old");
    } finally {
      hx.remove();
    }
  });

  test("upgrade, pf anchor check fails after demo-pf was replaced: the demo-pf plist comes back too", async () => {
    const hx = await makeHarness({ upgrade: true });
    try {
      hx.set("pg_ready");
      hx.set("pf_info_limit", 2);
      const oldPf = hx.read(`daemons/${LABELS.pf}.plist`);
      const oldPg = hx.read(`daemons/${LABELS.pg}.plist`);
      const result = await hx.run(INSTALL, [hx.checkout, "--skip-build"]);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /the pf anchor is not in place/);
      assert.equal(hx.read(`daemons/${LABELS.pf}.plist`), oldPf);
      assert.equal(hx.read(`launchd/system_${LABELS.pf}`), oldPf);
      assert.equal(hx.read(`daemons/${LABELS.pg}.plist`), oldPg);
      assert.equal(hx.read("prefix/env/api.env"), "OLD_API='1'\n");
      assert.ok(hx.loaded(`system/${LABELS.api}`) && hx.loaded(`system/${LABELS.web}`));
    } finally {
      hx.remove();
    }
  });

  test("upgrade with the cluster gone (no PG_VERSION): stops before stopping anything, and never runs initdb", async () => {
    const hx = await makeHarness({ upgrade: true, pgVersion: false });
    try {
      const result = await hx.run(INSTALL, [hx.checkout, "--skip-build"]);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /refusing to initdb on an upgrade/);
      assert.doesNotMatch(result.stdout, /pg-init: initdb/);
      assert.equal(hx.exists("prefix/state/pgdata/PG_VERSION"), false);
      assert.ok(!hx.lines("launchctl.log").some((c) => c.startsWith("bootout")), "nothing was stopped");
      assert.equal(hx.read("prefix/env/api.env"), "OLD_API='1'\n");
    } finally {
      hx.remove();
    }
  });

  test("first install failing at the pf check: demo-pg and demo-pf are removed again, current too; the LaunchAgents keep serving", async () => {
    const hx = await makeHarness();
    try {
      hx.set("pg_ready");
      hx.set("pf_info_limit", 2);
      const result = await hx.run(INSTALL, [hx.checkout, "--skip-build"]);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /the pf anchor is not in place/);
      assert.match(result.stdout, /pg-init: initdb/, "it got as far as creating the cluster");
      for (const label of [LABELS.pg, LABELS.pf]) {
        assert.equal(hx.exists(`daemons/${label}.plist`), false, `${label}.plist removed`);
        assert.equal(hx.loaded(`system/${label}`), false, `${label} booted out`);
      }
      assert.equal(hx.exists("prefix/current"), false);
      assert.ok(hx.exists("ctl/anchor-flushed"), "the anchor is flushed");
      for (const label of [LABELS.api, LABELS.web]) {
        assert.ok(hx.exists(`home/Library/LaunchAgents/${label}.plist`));
        assert.ok(hx.loaded(`gui/${hx.uid}/${label}`));
      }
      assert.equal(hx.exists("prefix/env/api.env") || hx.exists("prefix/env/web.env"), false, "the env files this run wrote are not left in env/");
      const [stash, ...more] = envBackups(hx);
      assert.equal(more.length, 0);
      assert.match(hx.read(`prefix/backup/${stash}/api.env`), /^PORT=/m, "they are in backup/env-<stamp>/");
      assert.match(hx.read(`prefix/backup/${stash}/web.env`), /^SERVE_PORT=/m);
    } finally {
      hx.remove();
    }
  });

  test("first install failing before step 4 is done: env files left by an earlier failed install and the temp file go too", async () => {
    const hx = await makeHarness();
    try {
      mkdirSync(hx.file("prefix/env"), { recursive: true });
      hx.set("../prefix/env/api.env", "EARLIER_API='1'\n");
      hx.set("../prefix/env/web.env", "EARLIER_WEB='1'\n");
      hx.set("chown_fail_env");
      const result = await hx.run(INSTALL, [hx.checkout, "--skip-build"]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.doesNotMatch(result.stdout, /wrote .*api\.env/, "it failed inside the first write_env");
      assert.deepEqual(readdirSync(hx.file("prefix/env")), [], "env/ is empty: no api.env, web.env or .<name>.env.<pid>");
      const [stash, ...more] = envBackups(hx);
      assert.equal(more.length, 0);
      assert.equal(hx.read(`prefix/backup/${stash}/api.env`), "EARLIER_API='1'\n");
      assert.equal(hx.read(`prefix/backup/${stash}/web.env`), "EARLIER_WEB='1'\n");
    } finally {
      hx.remove();
    }
  });

  test("first install: leftover demo daemons are booted out before initdb, and pg-init runs sandboxed", async () => {
    const hx = await makeHarness();
    try {
      for (const label of [LABELS.pg, LABELS.api, LABELS.web]) hx.set(`../launchd/system_${label}`);
      const result = await hx.run(INSTALL, [hx.checkout, "--skip-build"]);
      assert.equal(result.status, 1, result.stdout);
      const initdbAt = result.stdout.indexOf("pg-init: initdb");
      assert.ok(initdbAt > 0, result.stdout + result.stderr);
      for (const label of [LABELS.pg, LABELS.api, LABELS.web]) {
        const at = result.stdout.indexOf(`stopped system/${label}`);
        assert.ok(at >= 0 && at < initdbAt, `${label} stopped before initdb`);
      }
    } finally {
      hx.remove();
    }
    const code = readFileSync(join(import.meta.dirname, INSTALL), "utf8");
    const calls = code.split("\n").filter((l) => /pg-init\.sh"/.test(l) && !l.trim().startsWith("#"));
    assert.equal(calls.length, 1, calls.join("\n"));
    assert.match(calls[0], /as_demo \/usr\/bin\/sandbox-exec "\$\{ISO_PG_INIT_SANDBOX\[@\]\}" \/bin\/bash "\$RELEASE\/pg-init\.sh"/);
  });
});

describe("install-isolated.sh first-install recovery after the LaunchAgents are stopped", { skip }, () => {
  test("demo ports still taken at step 6: the LaunchAgents are restored and bootstrapped before the rollback fails, and this run's env files go to backup/", async () => {
    const hx = await makeHarness();
    try {
      hx.set("pg_ready");
      hx.set("lsof_listener", "4242\n");
      const result = await hx.run(INSTALL, [hx.checkout, "--skip-build"]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stderr, /install-isolated: error: the demo ports are still taken by another process/);
      assert.match(result.stdout, /rollback-isolated: port \d+ is still in use \(pid 4242/);
      assert.match(result.stderr, /rollback-isolated: error: LaunchAgents restored and bootstrapped, but the demo ports were still taken/);
      assert.doesNotMatch(result.stdout, /rollback-isolated: done/);
      const calls = hx.lines("launchctl.log");
      for (const label of [LABELS.api, LABELS.web]) {
        const plist = hx.file(`home/Library/LaunchAgents/${label}.plist`);
        const stoppedAt = calls.indexOf(`bootout gui/${hx.uid}/${label}`);
        const bootstrappedAt = calls.lastIndexOf(`bootstrap gui/${hx.uid} ${plist}`);
        assert.ok(stoppedAt >= 0, `step 6 booted ${label} out`);
        assert.ok(bootstrappedAt > stoppedAt, `the recovery bootstrapped ${label} again`);
        assert.equal(hx.read(`home/Library/LaunchAgents/${label}.plist`), hx.read(`prefix/backup/launchagents/${label}.plist`), `${label}.plist is back`);
        assert.ok(hx.loaded(`gui/${hx.uid}/${label}`), `${label} is loaded`);
      }
      assert.equal(hx.exists("prefix/env/api.env") || hx.exists("prefix/env/web.env"), false, "the env files this run wrote are not left in env/");
      const [stash, ...more] = envBackups(hx);
      assert.equal(more.length, 0);
      assert.match(hx.read(`prefix/backup/${stash}/api.env`), /^PORT=/m);
      assert.match(hx.read(`prefix/backup/${stash}/web.env`), /^SERVE_PORT=/m);
    } finally {
      hx.remove();
    }
  });
});

// Answers deploy_health_check like a healthy public demo.
function fakeDemo(port) {
  const routes = {
    "GET /health": [200, "ok"], "GET /api/health": [200, "ok"], "GET /": [200, '<div id="root"></div>'],
    "GET /api/me": [200, '{"level":"signed_out"}'], "POST /api/orders": [403, "{}"], "GET /api/world/houses": [200, '[{"propertyId":"p1"}]'],
  };
  const server = http.createServer((req, res) => {
    const [code, body] = routes[`${req.method} ${req.url}`] ?? [404, ""];
    req.resume();
    res.writeHead(code).end(body);
  });
  return new Promise((done) => server.listen(port, "127.0.0.1", () => done(server)));
}

describe("rollback-isolated.sh", { skip }, () => {
  let hx;
  let servers;

  before(async () => {
    hx = await makeHarness({ upgrade: true, migrations: { "001_init.sql": "SELECT 1;", "002_new_feature.sql": "SELECT FAIL;" } });
    servers = [await fakeDemo(hx.ports.api), await fakeDemo(hx.ports.web)];
  });
  after(() => {
    for (const s of servers ?? []) s.close();
    hx?.remove();
  });

  // As after an install: the agents' plists only in backup/launchagents/, the daemons loaded.
  const reset = () => {
    for (const label of [LABELS.api, LABELS.web]) {
      cpSync(hx.file(`home/Library/LaunchAgents/${label}.plist`), hx.file(`prefix/backup/launchagents/${label}.plist`));
      rmSync(hx.file(`launchd/gui_${hx.uid}_${label}`), { force: true });
    }
    for (const log of ["launchctl.log", "psql.log"]) rmSync(hx.file(log), { force: true });
  };

  test("a failing shared-cluster migration does not keep the LaunchAgents down", async () => {
    reset();
    const result = await hx.run("rollback-isolated.sh");
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /migration 002_new_feature\.sql failed/);
    assert.match(result.stdout, /warning: .*migrations/);
    for (const label of [LABELS.api, LABELS.web]) {
      assert.ok(hx.lines("launchctl.log").includes(`bootstrap gui/${hx.uid} ${hx.file(`home/Library/LaunchAgents/${label}.plist`)}`), `${label} bootstrapped`);
    }
    assert.match(result.stdout, /rollback-isolated: done/);
  });

  test("--no-migrate (the installer's recovery) writes nothing to the shared cluster", async () => {
    reset();
    const result = await hx.run("rollback-isolated.sh", ["--no-migrate"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(hx.read("psql.log"), null, "psql never ran");
    for (const label of [LABELS.api, LABELS.web]) assert.ok(hx.loaded(`gui/${hx.uid}/${label}`));
    const code = readFileSync(join(import.meta.dirname, INSTALL), "utf8");
    assert.match(code, /"\$SCRIPT_DIR\/rollback-isolated\.sh" --no-migrate/, "the first-install recovery passes --no-migrate");
  });

  test("re-run while the bootstrapped KeepAlive agents hold the ports themselves: they are stopped before the port check, and the rollback completes", async () => {
    reset();
    for (const label of [LABELS.api, LABELS.web]) hx.set(`../launchd/gui_${hx.uid}_${label}`);
    hx.set("lsof_agent_pid", "777\n");
    try {
      const result = await hx.run("rollback-isolated.sh");
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.doesNotMatch(result.stdout, /port \d+ is still in use/);
      const calls = hx.lines("launchctl.log");
      for (const label of [LABELS.api, LABELS.web]) {
        const stoppedAt = calls.indexOf(`bootout gui/${hx.uid}/${label}`);
        assert.ok(stoppedAt >= 0, `${label} booted out`);
        assert.ok(calls.lastIndexOf(`bootstrap gui/${hx.uid} ${hx.file(`home/Library/LaunchAgents/${label}.plist`)}`) > stoppedAt, `${label} bootstrapped again`);
        assert.ok(hx.loaded(`gui/${hx.uid}/${label}`));
      }
      assert.notEqual(hx.read("psql.log"), null, "the migrations ran");
      assert.match(result.stdout, /healthy: API/);
      assert.match(result.stdout, /rollback-isolated: done/);
    } finally {
      rmSync(hx.file("ctl/lsof_agent_pid"), { force: true });
    }
  });

  test("busy ports and a failed bootstrap: the error says the agents were not started", async () => {
    reset();
    hx.set("lsof_listener", "4242\n");
    hx.set("bootstrap_fail");
    try {
      const result = await hx.run("rollback-isolated.sh", ["--no-migrate"]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stderr, /rollback-isolated: error: LaunchAgents restored \(bootstrap failed; they start at the next login\), but the demo ports were still taken/);
      assert.doesNotMatch(result.stderr, /restored and bootstrapped/);
      for (const label of [LABELS.api, LABELS.web]) assert.ok(hx.exists(`home/Library/LaunchAgents/${label}.plist`));
    } finally {
      for (const f of ["lsof_listener", "bootstrap_fail"]) rmSync(hx.file(`ctl/${f}`), { force: true });
    }
  });
});
