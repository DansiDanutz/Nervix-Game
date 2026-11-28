/**
 * The root-only scripts, tested without root: create-user.sh against a fake
 * directory service, layout.sh on a temp prefix owned by the test user,
 * stage-release.sh on a fake checkout, root refusals, and shellcheck.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { DEPLOY_DIR, ISO_DIR, RUNTIME_FILES } from "./helpers.mjs";

const bash = (script, args = [], env = {}) => spawnSync("bash", [join(ISO_DIR, script), ...args], { encoding: "utf8", env: { ...process.env, ...env } });
const mode = (path) => (statSync(path).mode & 0o777).toString(8);
// Tight rmdir/symlink/unlink loop on argv[1] pointing at argv[2] (a bash loop forks too slowly to win the race).
const SWAPPER = `
import os, sys
link, target = sys.argv[1], sys.argv[2]
while True:
    for op in (lambda: os.rmdir(link), lambda: os.symlink(target, link), lambda: os.unlink(link)):
        try:
            op()
        except OSError:
            pass
`;
const SWAP_RUNS = 150;

describe("create-user.sh (fake directory service)", () => {
  let dir;
  let tools;
  let ds;

  const writeState = (state) => {
    writeFileSync(ds, JSON.stringify(state));
    rmSync(`${ds}.log`, { force: true });
  };
  const log = () => (existsSync(`${ds}.log`) ? readFileSync(`${ds}.log`, "utf8").trim().split("\n").filter(Boolean) : []);
  const run = (env = {}) => bash("create-user.sh", [], { NERVIX_ISO_FAKE_ROOT: "1", FAKE_DS: ds, ...tools, ...env });
  const baseState = () => ({
    users: { root: { UniqueID: "0" }, _taken: { UniqueID: "200" }, davidai: { UniqueID: "501" } },
    groups: { wheel: { PrimaryGroupID: "0" }, _grp201: { PrimaryGroupID: "201" }, staff: { PrimaryGroupID: "20" } },
    members: { staff: ["davidai"] },
  });

  before(() => {
    dir = mkdtempSync("/private/tmp/nxiso-ds-");
    ds = join(dir, "ds.json");
    tools = {};
    for (const tool of ["dscl", "sysadminctl", "dseditgroup"]) {
      const path = join(dir, tool);
      writeFileSync(path, `#!/bin/sh\nexec "${process.execPath}" "${join(ISO_DIR, "fake-dscl.mjs")}" ${tool} "$@"\n`);
      chmodSync(path, 0o755);
      tools[tool.toUpperCase()] = path;
    }
  });

  after(() => rmSync(dir, { recursive: true, force: true }));

  test("picks the first id in 200-400 free among users AND groups; dscl fallback when sysadminctl refuses", () => {
    writeState(baseState());
    const result = run({ FAKE_SYSADMINCTL: "refuse" });
    assert.equal(result.status, 0, result.stderr);
    const state = JSON.parse(readFileSync(ds, "utf8"));
    assert.deepEqual(state.groups._nervixdemo, { PrimaryGroupID: "202", RealName: "Nervix World demo", Password: "*" });
    assert.deepEqual(state.users._nervixdemo, {
      UniqueID: "202", PrimaryGroupID: "202", UserShell: "/usr/bin/false", NFSHomeDirectory: "/var/empty",
      RealName: "Nervix World demo", Password: "*", IsHidden: "1",
    });
    assert.match(result.stdout, /sysadminctl refused; creating with dscl/);
    assert.ok(log().some((l) => l.startsWith("sysadminctl -addUser _nervixdemo") && l.includes("-roleAccount") && l.includes("-UID 202")));
  });

  test("a re-run changes nothing", () => {
    rmSync(`${ds}.log`, { force: true });
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /_nervixdemo ok \(uid 202, gid 202, shell \/usr\/bin\/false, home \/var\/empty\)/);
    assert.deepEqual(log(), []);
  });

  test("with sysadminctl -roleAccount: fixes its defaults and removes it from staff", () => {
    writeState(baseState());
    const result = run({ FAKE_SYSADMINCTL: "create" });
    assert.equal(result.status, 0, result.stderr);
    const state = JSON.parse(readFileSync(ds, "utf8"));
    assert.equal(state.users._nervixdemo.UserShell, "/usr/bin/false");
    assert.equal(state.users._nervixdemo.NFSHomeDirectory, "/var/empty");
    assert.equal(state.users._nervixdemo.PrimaryGroupID, "202");
    assert.deepEqual(state.members.staff, ["davidai"]);
    assert.match(result.stdout, /created with sysadminctl -roleAccount/);
    // sysadminctl leaves a ShadowHash authority; Password '*' alone does not remove it.
    assert.equal(state.users._nervixdemo.AuthenticationAuthority, undefined);
    assert.ok(log().includes("dscl -delete /Users/_nervixdemo AuthenticationAuthority"));
  });

  for (const [what, change, message] of [
    ["an authentication authority (ShadowHash)", (u) => { u.AuthenticationAuthority = ";ShadowHash;"; }, /has an AuthenticationAuthority/],
    ["a password", (u) => { u.Password = "********"; }, /Password is not \*/],
    ["not hidden", (u) => { u.IsHidden = "0"; }, /IsHidden is not 1/],
    ["in com.apple.access_ssh", null, /member of com\.apple\.access_ssh/],
    ["in com.apple.access_screensharing", null, /member of com\.apple\.access_screensharing/],
  ]) {
    test(`an existing account with ${what} is refused, never modified`, () => {
      const state = baseState();
      state.groups._nervixdemo = { PrimaryGroupID: "300" };
      state.users._nervixdemo = { UniqueID: "300", PrimaryGroupID: "300", UserShell: "/usr/bin/false", NFSHomeDirectory: "/var/empty", Password: "*", IsHidden: "1" };
      if (change) change(state.users._nervixdemo);
      else state.members[what.slice(3)] = ["_nervixdemo"];
      writeState(state);
      const result = run();
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, message);
      assert.deepEqual(log(), []);
    });
  }

  test("an existing but different account is reported, never modified", () => {
    const state = baseState();
    state.groups._nervixdemo = { PrimaryGroupID: "300" };
    state.users._nervixdemo = { UniqueID: "300", PrimaryGroupID: "300", UserShell: "/bin/zsh", NFSHomeDirectory: "/var/empty" };
    writeState(state);
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /UserShell is \/bin\/zsh/);
    assert.deepEqual(log(), []);
  });

  test("no free id: fails without creating anything", () => {
    const state = baseState();
    for (let id = 200; id <= 400; id += 1) state.users[`_u${id}`] = { UniqueID: String(id) };
    writeState(state);
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no free id in 200-400/);
    assert.deepEqual(log(), []);
  });

  test("refuses to run without root", () => {
    const result = bash("create-user.sh", [], { ...tools, FAKE_DS: ds });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /run as root/);
  });
});

describe("layout.sh", () => {
  let prefix;
  const me = userInfo().username;
  const group = spawnSync("id", ["-gn"], { encoding: "utf8" }).stdout.trim();
  const env = () => ({ NERVIX_ISO_FAKE_ROOT: "1", NERVIX_DEMO_PREFIX: prefix, NERVIX_DEMO_USER: me, NERVIX_DEMO_GROUP: group, NERVIX_ROOT_USER: me, NERVIX_ROOT_GROUP: group });

  before(() => {
    prefix = join(mkdtempSync("/private/tmp/nxiso-layout-"), "nervix-demo");
  });
  after(() => rmSync(join(prefix, ".."), { recursive: true, force: true }));

  test("creates the tree with the documented modes, idempotently", () => {
    for (let run = 0; run < 2; run += 1) {
      const result = bash("layout.sh", [], env());
      assert.equal(result.status, 0, result.stderr);
    }
    assert.deepEqual(
      Object.fromEntries(["", "releases", "backup", "env", "state", "state/pgsock", "state/logs", "state/runtime"].map((d) => [d || ".", mode(join(prefix, d))])),
      { ".": "755", releases: "755", backup: "700", env: "750", state: "700", "state/pgsock": "700", "state/logs": "700", "state/runtime": "700" },
    );
  });

  test("resets a loosened mode on re-run, and refuses a symlinked prefix", () => {
    chmodSync(join(prefix, "state"), 0o755);
    assert.equal(bash("layout.sh", [], env()).status, 0);
    assert.equal(mode(join(prefix, "state")), "700");
    const link = join(prefix, "..", "linked");
    symlinkSync(prefix, link);
    const result = bash("layout.sh", [], { ...env(), NERVIX_DEMO_PREFIX: link });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /is a symlink; refusing/);
  });

  test("a symlink planted in state/ (demo-owned) is refused and its target left alone", () => {
    const target = join(prefix, "..", "victim");
    writeFileSync(target, "root-owned file in production");
    chmodSync(target, 0o644);
    const logs = join(prefix, "state", "logs");
    rmSync(logs, { recursive: true, force: true });
    symlinkSync(target, logs);
    try {
      const result = bash("layout.sh", [], env());
      assert.equal(result.status, 1);
      assert.match(result.stderr, /state\/logs is not a plain directory; refusing/);
      assert.equal(mode(target), "644");
    } finally {
      rmSync(logs, { force: true });
    }
    assert.equal(bash("layout.sh", [], env()).status, 0);
  });

  test("a process swapping state/logs with a symlink while layout.sh runs never gets the target chmod-ed", async () => {
    const target = join(prefix, "..", "victim2");
    writeFileSync(target, "x");
    chmodSync(target, 0o644);
    const logs = join(prefix, "state", "logs");
    // What a compromised demo process could do: it owns state/, so it can rename entries in it.
    const swapper = spawn("python3", ["-I", "-c", SWAPPER, logs, target], { stdio: "ignore" });
    try {
      for (let run = 0; run < SWAP_RUNS; run += 1) {
        await new Promise((done) => spawn("bash", [join(ISO_DIR, "layout.sh")], { env: { ...process.env, ...env() }, stdio: "ignore" }).once("exit", done));
        assert.equal(mode(target), "644", `run ${run}: the symlink target was changed`);
      }
    } finally {
      swapper.kill("SIGKILL");
      await new Promise((done) => (swapper.exitCode !== null ? done() : swapper.once("exit", done)));
    }
    rmSync(logs, { recursive: true, force: true });
    assert.equal(bash("layout.sh", [], env()).status, 0);
    assert.equal(mode(logs), "700");
  });

  test("refuses to run without root, and without the demo user", () => {
    assert.match(bash("layout.sh", [], { NERVIX_DEMO_PREFIX: prefix }).stderr, /run as root/);
    assert.match(bash("layout.sh", [], { NERVIX_ISO_FAKE_ROOT: "1", NERVIX_DEMO_PREFIX: prefix, NERVIX_DEMO_USER: "_nobody_here_x" }).stderr, /does not exist/);
  });
});

describe("stage-release.sh", () => {
  let dir;
  let checkout;

  before(() => {
    dir = mkdtempSync("/private/tmp/nxiso-stage-");
    checkout = join(dir, "checkout");
    const files = {
      "app/dist/index.html": '<div id="root"></div>',
      "app/dist/assets/a.js": "1",
      "app/src/secret-source.ts": "not shipped",
      "server/package.json": "{}",
      "server/src/index.mjs": "",
      "server/db/migrations/001_init.sql": "",
      "server/seed/public-demo.mjs": "",
      "server/test/x.test.mjs": "not shipped",
      "server/node_modules/.pnpm/pg@8/node_modules/pg/package.json": "{}",
      "shared/contracts/c.json": "{}",
      "scripts/deploy/serve.mjs": "",
      ...Object.fromEntries(RUNTIME_FILES.map((f) => [`scripts/deploy/isolated/${f}`, readFileSync(join(ISO_DIR, f), "utf8")])),
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(checkout, path, ".."), { recursive: true });
      writeFileSync(join(checkout, path), text);
    }
    symlinkSync(".pnpm/pg@8/node_modules/pg", join(checkout, "server/node_modules/pg"));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test("copies only what the services run, runtime files at the release root, relative links kept", () => {
    const dest = join(dir, "r1");
    const result = bash("stage-release.sh", [checkout, dest]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(dest).sort(), ["RELEASE", "app", ...RUNTIME_FILES, "scripts", "server", "shared"].sort());
    assert.deepEqual(readdirSync(join(dest, "server")).sort(), ["db", "node_modules", "package.json", "seed", "src"]);
    assert.deepEqual(readdirSync(join(dest, "app")), ["dist"]);
    assert.ok(existsSync(join(dest, "server/node_modules/pg/package.json")));
    assert.match(readFileSync(join(dest, "RELEASE"), "utf8"), /^revision=/);
  });

  test("refuses a symlink that leaves the release, and an existing destination", () => {
    const evil = join(checkout, "server/node_modules/evil");
    symlinkSync("/Users", evil);
    try {
      const result = bash("stage-release.sh", [checkout, join(dir, "r2")]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /symlink leaves the release: server\/node_modules\/evil/);
    } finally {
      rmSync(evil);
    }
    assert.match(bash("stage-release.sh", [checkout, join(dir, "r1")]).stderr, /already exists/);
  });

  test("refuses an unbuilt checkout", () => {
    rmSync(join(checkout, "app/dist/index.html"));
    assert.match(bash("stage-release.sh", [checkout, join(dir, "r3")]).stderr, /checkout lacks app\/dist\/index.html/);
  });
});

describe("install-isolated.sh / rollback-isolated.sh guards", () => {
  test("both refuse to run without root before touching anything", () => {
    const install = bash("install-isolated.sh", ["/nonexistent"]);
    assert.equal(install.status, 1);
    assert.match(install.stderr, /run as root/);
    const rollback = bash("rollback-isolated.sh");
    assert.equal(rollback.status, 1);
    assert.match(rollback.stderr, /run as root/);
  });

  test("install.sh still loads lib.sh and parses its arguments (refactor smoke check)", () => {
    const result = spawnSync("bash", [join(DEPLOY_DIR, "install.sh")], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), "install: error: usage: install.sh <checkout> [--funnel]");
    const lib = spawnSync("bash", ["-c", 'source "$1"; declare -F deploy_build deploy_apply_migrations deploy_health_check', "_", join(DEPLOY_DIR, "lib.sh")], { encoding: "utf8" });
    assert.equal(lib.stdout.trim().split("\n").length, 3, lib.stderr);
  });

  test("rollback --restore-data never pg_restores the demo dump as a superuser (restore-data.sh, not migrate-db.sh)", () => {
    const code = readFileSync(join(ISO_DIR, "rollback-isolated.sh"), "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    assert.doesNotMatch(code, /migrate-db\.sh/);
    assert.match(code, /"\$SCRIPT_DIR\/restore-data\.sh"/);
    assert.match(code, /--restore-role "\$ISO_RESTORE_ROLE"/);
    assert.match(code, /--migrations-from "\$RESTORE_RELEASE"/);
    assert.match(readFileSync(join(ISO_DIR, "config.sh"), "utf8"), /^readonly ISO_RESTORE_ROLE=nervix_demo_restore$/m);
  });

  test("install-isolated.sh keeps the Funnel and the shared cluster's config out of its commands", () => {
    for (const script of ["install-isolated.sh", "rollback-isolated.sh", "migrate-db.sh", "restore-data.sh"]) {
      const code = readFileSync(join(ISO_DIR, script), "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
      assert.doesNotMatch(code, /tailscale|\bfunnel\s+(--|on|off|reset)/i, `${script} must not touch the Funnel`);
      assert.doesNotMatch(code, /pg_ctl|postgresql\.conf|pg_hba|brew services|ALTER SYSTEM/i, `${script} must not touch the shared cluster's config`);
    }
  });
});

describe("install-isolated.sh exit handling (config.sh iso_install_exit_traps, with /bin/bash 3.2)", () => {
  let dir;
  // The construct install-isolated.sh uses: recovery runs on ANY exit before
  // iso_mark_completed, signals included, whatever $? happens to be.
  const HARNESS = `set -euo pipefail
ISO_SCRIPT=harness
source "$1"
recover() { echo "recovered" >> "$MARK"; }
tidy() { echo "tidied" >> "$MARK"; }
ISO_ON_EXIT=tidy
iso_install_exit_traps
ISO_ON_FAILURE=recover
echo ready
case "$2" in
  fail) false ;;
  exit0) exit 0 ;;
  wait) sleep 3 ;;
  complete) iso_mark_completed ;;
esac
`;
  const start = (mode, mark) => spawn("/bin/bash", ["-c", HARNESS, "harness", join(ISO_DIR, "config.sh"), mode], { env: { ...process.env, MARK: mark }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const finish = (child) => new Promise((done) => {
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.once("exit", (code, signal) => done({ code, signal, out }));
  });
  // Resolves at "ready", or when the harness exits first (so a broken harness fails instead of hanging).
  const ready = (child) => new Promise((done) => { child.stdout.once("data", done); child.once("exit", done); });
  const marks = (mark) => (existsSync(mark) ? readFileSync(mark, "utf8").trim().split("\n") : []);

  before(() => { dir = mkdtempSync("/private/tmp/nxiso-trap-"); });
  after(() => rmSync(dir, { recursive: true, force: true }));

  for (const [signal, code] of [["SIGINT", 130], ["SIGHUP", 129], ["SIGTERM", 143]]) {
    for (const target of ["script", "process group"]) {
      test(`${signal} to the ${target} runs the recovery and exits ${code}`, async () => {
        const mark = join(dir, `${signal}-${target.replace(" ", "-")}`);
        const child = start("wait", mark);
        const done = finish(child);
        await ready(child);
        process.kill(target === "script" ? child.pid : -child.pid, signal);
        const result = await done;
        assert.equal(result.code, code, result.out);
        assert.deepEqual(marks(mark), ["recovered", "tidied"]);
      });
    }
  }

  test("a failing command runs the recovery and keeps its status", async () => {
    const mark = join(dir, "fail");
    const result = await finish(start("fail", mark));
    assert.equal(result.code, 1);
    assert.deepEqual(marks(mark), ["recovered", "tidied"]);
  });

  test("exit 0 before completion still counts as a failure", async () => {
    const mark = join(dir, "exit0");
    const result = await finish(start("exit0", mark));
    assert.equal(result.code, 1);
    assert.deepEqual(marks(mark), ["recovered", "tidied"]);
  });

  test("after iso_mark_completed: no recovery, exit 0, cleanup still runs", async () => {
    const mark = join(dir, "complete");
    const result = await finish(start("complete", mark));
    assert.equal(result.code, 0, result.out);
    assert.deepEqual(marks(mark), ["tidied"]);
  });

  test("install-isolated.sh arms recovery before it changes anything and completes only after the listener check", () => {
    const code = readFileSync(join(ISO_DIR, "install-isolated.sh"), "utf8");
    const at = (re) => {
      const m = code.match(re);
      assert.ok(m, `install-isolated.sh lacks ${re}`);
      return m.index;
    };
    assert.doesNotMatch(code, /trap '[^']*\$\?/, "no trap decides on $?");
    assert.ok(at(/^iso_install_exit_traps$/m) < at(/stage-release\.sh/), "traps before the first change");
    assert.ok(at(/^ISO_ON_FAILURE=recover_before_stop$/m) < at(/^mv "\$STAGING" "\$RELEASE"$/m), "current is restored on failure from step 3 on");
    const completed = at(/^iso_mark_completed$/m);
    assert.ok(at(/is not served by \$ISO_DEMO_USER/) < completed, "completed only after the listener-owner check");
    assert.equal(code.match(/^iso_mark_completed$/gm).length, 1);
  });

  test("an upgrade rolls back inside the isolated setup; only a first install goes back to the LaunchAgents", () => {
    const code = readFileSync(join(ISO_DIR, "install-isolated.sh"), "utf8");
    assert.match(code, /if \(\( IS_UPGRADE == 1 \)\); then ISO_ON_FAILURE=rollback_upgrade; else ISO_ON_FAILURE=rollback_first_install; fi/);
    const upgrade = code.slice(code.indexOf("rollback_upgrade() {"), code.indexOf("\n}\n", code.indexOf("rollback_upgrade() {")));
    assert.doesNotMatch(upgrade, /rollback-isolated\.sh/);
    assert.match(upgrade, /restore_current/);
    assert.match(upgrade, /deploy_health_check/);
    assert.match(code, /cp -p "\$ISO_DAEMON_DIR\/\$label\.plist" "\$UPGRADE_BACKUP\/"/, "previous daemon plists are saved before install_daemon overwrites them");
  });

  test("install-isolated.sh refuses to stop the old services unless the pf anchor is loaded; rollback removes it", () => {
    const code = readFileSync(join(ISO_DIR, "install-isolated.sh"), "utf8");
    const check = code.indexOf('/bin/bash "$RELEASE/pf-anchor.sh" check');
    assert.ok(check > 0 && check > code.indexOf('install_daemon "$ISO_PF_LABEL"'), "the anchor is checked after its daemon starts");
    assert.ok(check < code.indexOf("# ---------- 6. stop the old services"), "and before anything is stopped");
    assert.match(code, /is not served by \$ISO_DEMO_USER[\s\S]*pf-anchor\.sh" check[\s\S]*^iso_mark_completed$/m, "and again before completion");
    const rollback = readFileSync(join(ISO_DIR, "rollback-isolated.sh"), "utf8");
    assert.match(rollback, /"\$SCRIPT_DIR\/pf-anchor\.sh" unload/);
    assert.match(rollback, /for label in "\$ISO_WEB_LABEL" "\$ISO_API_LABEL" "\$ISO_PG_LABEL" "\$ISO_PF_LABEL"; do/);
  });

  test("on an upgrade, current moves to the new release only after migrations and seed", () => {
    const code = readFileSync(join(ISO_DIR, "install-isolated.sh"), "utf8");
    const switchAt = code.indexOf('if (( IS_UPGRADE == 1 )); then ln -sfh "releases/$REV" "$ISO_CURRENT"');
    assert.ok(switchAt > 0, "the deferred switch exists");
    assert.ok(switchAt > code.indexOf("deploy_apply_migrations"), "after the migrations");
    assert.ok(switchAt > code.indexOf("seed/public-demo.mjs"), "after the seed");
    assert.ok(switchAt < code.indexOf('install_daemon "$ISO_API_LABEL"'), "before the new daemons start");
    assert.match(code, /if \(\( IS_UPGRADE == 0 \)\); then ln -sfh "releases\/\$REV" "\$ISO_CURRENT"/);
  });
});

describe("shellcheck", { skip: spawnSync("sh", ["-c", "command -v shellcheck"]).status === 0 ? false : "shellcheck not installed" }, () => {
  test("every deploy shell script is clean", () => {
    const scripts = [
      ...readdirSync(ISO_DIR).filter((f) => f.endsWith(".sh")).map((f) => join("scripts/deploy/isolated", f)),
      "scripts/deploy/install.sh", "scripts/deploy/rollback.sh", "scripts/deploy/lib.sh",
    ];
    const result = spawnSync("shellcheck", ["-x", ...scripts], { cwd: join(DEPLOY_DIR, "..", ".."), encoding: "utf8" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  test("every script parses with macOS /bin/bash 3.2 (what sudo runs)", () => {
    for (const f of readdirSync(ISO_DIR).filter((n) => n.endsWith(".sh"))) {
      const result = spawnSync("/bin/bash", ["-n", join(ISO_DIR, f)], { encoding: "utf8" });
      assert.equal(result.status, 0, `${f}: ${result.stderr}`);
    }
  });
});
