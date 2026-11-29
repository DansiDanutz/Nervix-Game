/**
 * The pf anchor that keeps the two demo ports off every interface but lo0
 * (SBPL's "localhost:<port>" also lets a sandboxed process bind 0.0.0.0).
 * The rules are parsed by the real pfctl (-n works without root); loading
 * and checking run against a fake pfctl that keeps its state in a temp dir.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ISO_DIR } from "./helpers.mjs";

const RULES = join(ISO_DIR, "nervix-demo.pf.conf");
const parsed = () => spawnSync("/sbin/pfctl", ["-nvf", RULES], { encoding: "utf8" });
const configValue = (name) => readFileSync(join(ISO_DIR, "config.sh"), "utf8").match(new RegExp(`^readonly ${name}=(\\d+)$`, "m"))[1];

describe("nervix-demo.pf.conf", () => {
  test("parses, and blocks exactly the two demo ports (TCP and UDP) inbound on every interface but lo0", () => {
    const result = parsed();
    assert.equal(result.status, 0, result.stderr);
    const rules = result.stdout.split("\n").filter(Boolean);
    const ports = [configValue("ISO_API_PORT"), configValue("ISO_WEB_PORT")];
    assert.deepEqual(rules.sort(), ports.flatMap((p) => ["tcp", "udp"].map((proto) => `block drop in quick on ! lo0 proto ${proto} from any to any port = ${p}`)).sort());
  });
});

describe("pf-anchor.sh (fake pfctl)", () => {
  let dir;
  let fake;
  const run = (args, env = {}) => spawnSync("bash", [join(ISO_DIR, "pf-anchor.sh"), ...args], {
    encoding: "utf8", env: { ...process.env, NERVIX_ISO_FAKE_ROOT: "1", PFCTL: fake, FAKE_PF: dir, ...env },
  });
  const reset = ({ enabled = false, main = 'scrub-anchor "com.apple/*" all fragment reassemble\nanchor "com.apple/*" all\n' } = {}) => {
    for (const f of ["enabled", "anchor", "calls"]) rmSync(join(dir, f), { force: true });
    if (enabled) writeFileSync(join(dir, "enabled"), "");
    writeFileSync(join(dir, "main"), main);
  };
  const calls = () => (existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").trim().split("\n") : []);

  before(() => {
    dir = mkdtempSync("/private/tmp/nxiso-pf-");
    fake = join(dir, "pfctl");
    writeFileSync(fake, `#!/bin/bash
printf "%s\\n" "$*" >> "$FAKE_PF/calls"
case "$*" in
  "-a com.apple/nervix-world-demo -f "*) /sbin/pfctl -nvf "$4" 2>/dev/null > "$FAKE_PF/anchor" ;;
  "-a com.apple/nervix-world-demo -n -v -f "*) /sbin/pfctl -nvf "$6" 2>/dev/null ;;
  "-a com.apple/nervix-world-demo -s rules") cat "$FAKE_PF/anchor" 2>/dev/null ;;
  "-a com.apple/nervix-world-demo -F rules") rm -f "$FAKE_PF/anchor" ;;
  "-E") touch "$FAKE_PF/enabled"; echo "Token : 42" >&2 ;;
  "-s info") if [[ -e "$FAKE_PF/enabled" ]]; then echo "Status: Enabled for 0 days"; else echo "Status: Disabled"; fi ;;
  "-s rules") cat "$FAKE_PF/main" ;;
  *) echo "fake pfctl: unexpected $*" >&2; exit 2 ;;
esac
`);
    chmodSync(fake, 0o755);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test("load: loads the anchor, enables pf when it is off, then checks", () => {
    reset();
    const result = run(["load"]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(calls().includes("-E"));
    assert.match(result.stdout, /anchor com\.apple\/nervix-world-demo loaded; pf enabled; demo ports blocked off lo0/);
  });

  test("load when pf is already enabled does not take another enable reference", () => {
    reset({ enabled: true });
    assert.equal(run(["load"]).status, 0);
    assert.ok(!calls().includes("-E"));
  });

  test("check fails when pf is disabled, when the main ruleset has no com.apple/* anchor, or when the anchor is empty", () => {
    reset();
    run(["load"]);
    rmSync(join(dir, "enabled"));
    assert.match(run(["check"]).stderr, /pf is not enabled/);
    reset({ enabled: true, main: "pass all\n" });
    run(["load"]);
    assert.match(run(["check"]).stderr, /main ruleset has no anchor "com\.apple\/\*"/);
    reset({ enabled: true });
    assert.match(run(["check"]).stderr, /anchor com\.apple\/nervix-world-demo does not hold the rules/);
  });

  test("unload flushes only the anchor (pf stays as it is)", () => {
    reset({ enabled: true });
    run(["load"]);
    assert.equal(run(["unload"]).status, 0);
    assert.ok(!existsSync(join(dir, "anchor")));
    assert.ok(existsSync(join(dir, "enabled")));
  });

  test("refuses without root and with an unknown command", () => {
    assert.match(spawnSync("bash", [join(ISO_DIR, "pf-anchor.sh"), "check"], { encoding: "utf8" }).stderr, /run as root/);
    assert.match(run(["flush-everything"]).stderr, /usage/);
  });
});
