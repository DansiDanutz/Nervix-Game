import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";
import { parseArgs, parseTarget, probe, waitForAll } from "./launcher.mjs";

const LAUNCHER = join(import.meta.dirname, "launcher.mjs");

describe("launcher argument parsing", () => {
  test("parses unix and tcp targets", () => {
    assert.deepEqual({ ...parseTarget("unix:/s/.s.PGSQL.5433") }, { kind: "unix", path: "/s/.s.PGSQL.5433", label: "unix:/s/.s.PGSQL.5433" });
    assert.deepEqual({ ...parseTarget("tcp:127.0.0.1:28810") }, { kind: "tcp", host: "127.0.0.1", port: 28810, label: "tcp:127.0.0.1:28810" });
  });

  test("rejects relative sockets, bad ports and unknown schemes", () => {
    assert.throws(() => parseTarget("unix:rel/sock"), /absolute/);
    assert.throws(() => parseTarget("tcp:127.0.0.1:70000"), /bad port/);
    assert.throws(() => parseTarget("http://x"), /unknown wait target/);
  });

  test("splits launcher options from the entry and its arguments", () => {
    const parsed = parseArgs(["--wait", "unix:/a", "--wait", "tcp:h:1", "--timeout-ms", "5", "--", "/e.mjs", "x", "--y"]);
    assert.equal(parsed.waits.length, 2);
    assert.equal(parsed.timeoutMs, 5);
    assert.equal(parsed.entry, "/e.mjs");
    assert.deepEqual([...parsed.entryArgs], ["x", "--y"]);
  });

  test("requires an entry after --", () => {
    assert.throws(() => parseArgs(["--wait", "unix:/a"]), /usage/);
    assert.throws(() => parseArgs(["--wait", "unix:/a", "--"]), /usage/);
    assert.throws(() => parseArgs(["--bogus", "1", "--", "/e.mjs"]), /unknown option/);
    assert.throws(() => parseArgs(["--wait", "--", "/e.mjs"]), /needs a value/);
  });
});

describe("launcher waiting and running", () => {
  let dir;
  let server;
  let socketPath;

  before(async () => {
    dir = mkdtempSync("/private/tmp/nxiso-launch-");
    socketPath = join(dir, "s.sock");
    server = net.createServer((c) => c.end());
    await new Promise((r) => server.listen(socketPath, r));
  });

  after(() => {
    server?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test("probe reports an accepting socket and a missing one", async () => {
    assert.equal(await probe(parseTarget(`unix:${socketPath}`)), true);
    assert.equal(await probe(parseTarget(`unix:${join(dir, "missing.sock")}`)), false);
  });

  test("waitForAll times out on a target that never accepts", async () => {
    await assert.rejects(waitForAll([parseTarget(`unix:${join(dir, "never.sock")}`)], { timeoutMs: 300, retryMs: 50, log: () => {} }), /timed out after 300 ms/);
  });

  test("waits, then runs the entry in-process with argv rewritten to the entry's real path", () => {
    const entry = join(dir, "entry.mjs");
    writeFileSync(entry, `import { pathToFileURL } from "node:url";
console.log(JSON.stringify({ argv: process.argv.slice(1), main: import.meta.url === pathToFileURL(process.argv[1]).href, pid: process.pid }));\n`);
    const link = join(dir, "current");
    symlinkSync(dir, link);
    const result = spawnSync(process.execPath, [LAUNCHER, "--wait", `unix:${socketPath}`, "--", join(link, "entry.mjs"), "a1"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trim().split("\n");
    assert.match(lines[0], /is up$/);
    const report = JSON.parse(lines.at(-1));
    assert.deepEqual(report.argv, [entry, "a1"]);
    assert.equal(report.main, true);
  });

  test("runs when itself started through a symlink (as from current/)", () => {
    const linked = join(dir, "launcher-link.mjs");
    symlinkSync(LAUNCHER, linked);
    const entry = join(dir, "entry2.mjs");
    writeFileSync(entry, `console.log("entry ran");\n`);
    const result = spawnSync(process.execPath, [linked, "--", entry], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /entry ran/);
  });

  test("exits 1 with the reason when a dependency never comes up", () => {
    const result = spawnSync(process.execPath, [LAUNCHER, "--wait", `unix:${join(dir, "nope.sock")}`, "--timeout-ms", "200", "--", "/nonexistent.mjs"], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /launcher: timed out after 200 ms waiting for unix:/);
  });
});
