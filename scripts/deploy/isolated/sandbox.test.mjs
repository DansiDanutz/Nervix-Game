/**
 * nervix-demo.sb and nervix-demo-pg.sb, enforced by the real kernel sandbox
 * (sandbox-exec works without root). A temp cluster owned by the test user,
 * on a temp socket dir, stands in for the demo cluster.
 *
 *   node --test scripts/deploy/isolated/sandbox.test.mjs
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import { freePort, makeRoot, PG_BIN, psql, removeRoot, runSandboxedNode, SHARED_PG_SOCKET, startCluster } from "./helpers.mjs";

const HOME_FILE = join(homedir(), ".zshrc");
const skip = PG_BIN ? false : "postgresql@16 is not installed";

/** A probe script's single-line JSON answer. */
function probe(layout, ports, code) {
  const result = runSandboxedNode(layout, ports, `(async () => { ${code} })().then((v) => console.log(JSON.stringify(v)), (e) => console.log(JSON.stringify({ thrown: e.code ?? e.message })))`);
  assert.equal(result.status, 0, `sandboxed node failed: ${result.stderr}`);
  return JSON.parse(result.stdout.split("\n").at(-1));
}

const connectCode = (target) => `
  const net = require("node:net");
  return await new Promise((done) => {
    const s = net.connect(${JSON.stringify(target)});
    s.once("connect", () => { s.destroy(); done({ connected: true }); });
    s.once("error", (e) => done({ error: e.code }));
  });`;

describe("nervix-demo.sb (node services)", { skip }, () => {
  let layout;
  let cluster;
  let ports;
  let outside;

  before(async () => {
    layout = makeRoot();
    ports = { apiPort: await freePort(), webPort: await freePort() };
    cluster = await startCluster(layout);
    outside = mkdtempSync("/private/tmp/nxiso-outside-");
    writeFileSync(join(outside, "secret.txt"), "not for the demo");
    writeFileSync(join(layout.release, "marker.txt"), "release file");
    writeFileSync(join(layout.env, "api.env"), "X='1'\n");
  });

  after(async () => {
    await cluster?.stop();
    rmSync(outside, { recursive: true, force: true });
    if (layout) removeRoot(layout);
  });

  test("(a) cannot read ~/.zshrc, list /Users, or read any file under /Users", () => {
    const answer = probe(layout, ports, `
      const fs = require("node:fs");
      const tryIt = (f) => { try { f(); return "allowed"; } catch (e) { return e.code; } };
      return {
        zshrc: tryIt(() => fs.readFileSync(${JSON.stringify(HOME_FILE)})),
        usersDir: tryIt(() => fs.readdirSync("/Users")),
        homeDir: tryIt(() => fs.readdirSync(${JSON.stringify(homedir())})),
        sharedFile: tryIt(() => fs.readFileSync("/Users/Shared/.localized")),
        checkout: tryIt(() => fs.readFileSync(${JSON.stringify(join(import.meta.dirname, "nervix-demo.sb"))})),
      };`);
    assert.deepEqual(answer, { zshrc: "EPERM", usersDir: "EPERM", homeDir: "EPERM", sharedFile: "EPERM", checkout: "EPERM" });
  });

  test("(a) cannot stat or test for the existence of anything under /Users, /Volumes or /opt/homebrew/var", () => {
    const answer = probe(layout, ports, `
      const fs = require("node:fs");
      const stat = (p) => { try { fs.statSync(p); return "allowed"; } catch (e) { return e.code; } };
      return {
        statZshrc: stat(${JSON.stringify(HOME_FILE)}),
        statShared: stat("/Users/Shared"),
        statBrewVar: stat("/opt/homebrew/var"),
        existsZshrc: fs.existsSync(${JSON.stringify(HOME_FILE)}),
        existsShared: fs.existsSync("/Users/Shared"),
        existsVolumes: fs.existsSync("/Volumes"),
        existsBrewVar: fs.existsSync("/opt/homebrew/var/postgresql@16"),
      };`);
    assert.deepEqual(answer, {
      statZshrc: "EPERM", statShared: "EPERM", statBrewVar: "EPERM",
      existsZshrc: false, existsShared: false, existsVolumes: false, existsBrewVar: false,
    });
  });

  test("(a) cannot read or write files outside the release, env and state", () => {
    const answer = probe(layout, ports, `
      const fs = require("node:fs");
      const tryIt = (f) => { try { f(); return "allowed"; } catch (e) { return e.code; } };
      return {
        readOutside: tryIt(() => fs.readFileSync(${JSON.stringify(join(outside, "secret.txt"))})),
        writeOutside: tryIt(() => fs.writeFileSync(${JSON.stringify(join(outside, "new.txt"))}, "x")),
        writeRelease: tryIt(() => fs.writeFileSync(${JSON.stringify(join(layout.release, "new.txt"))}, "x")),
        writeEnv: tryIt(() => fs.writeFileSync(${JSON.stringify(join(layout.env, "api.env"))}, "x")),
        brewVar: tryIt(() => fs.readdirSync("/opt/homebrew/var")),
        brewEtcOpenssl: tryIt(() => fs.readdirSync("/opt/homebrew/etc")),
      };`);
    assert.deepEqual(answer, { readOutside: "EPERM", writeOutside: "EPERM", writeRelease: "EPERM", writeEnv: "EPERM", brewVar: "EPERM", brewEtcOpenssl: "EPERM" });
  });

  test("(b) cannot connect to the shared cluster's socket or to 127.0.0.1:5432", () => {
    assert.deepEqual(probe(layout, ports, connectCode({ path: SHARED_PG_SOCKET })), { error: "EPERM" });
    assert.deepEqual(probe(layout, ports, connectCode({ path: "/private/tmp/.s.PGSQL.5432" })), { error: "EPERM" });
    assert.deepEqual(probe(layout, ports, connectCode({ host: "127.0.0.1", port: 5432 })), { error: "EPERM" });
    assert.deepEqual(probe(layout, ports, connectCode({ host: "::1", port: 5432 })), { error: "EPERM" });
  });

  test("(b) cannot reach other loopback ports (only the API port is allowed outbound)", () => {
    assert.deepEqual(probe(layout, ports, connectCode({ host: "127.0.0.1", port: 8787 })), { error: "EPERM" });
    assert.deepEqual(probe(layout, ports, connectCode({ host: "127.0.0.1", port: 18787 })), { error: "EPERM" });
  });

  test("(b) no outbound 443 or DNS: this host's own addresses (tailnet, LAN), the internet, UDP 53", () => {
    // Tailscale serve listens on the tailnet address and proxies to loopback services.
    const own = Object.values(networkInterfaces()).flat().filter((a) => !a.internal && a.family === "IPv4").map((a) => a.address);
    for (const host of [...own, "1.1.1.1"]) {
      assert.deepEqual(probe(layout, ports, connectCode({ host, port: 443 })), { error: "EPERM" }, `${host}:443`);
    }
    const udp = probe(layout, ports, `
      const s = require("node:dgram").createSocket("udp4");
      return await new Promise((done) => {
        s.once("error", (e) => done({ error: e.code })); // the implicit bind is what the profile refuses
        s.send(Buffer.from("x"), 53, "1.1.1.1", (e) => { if (!e) { s.close(); done({ sent: true }); } });
      });`);
    assert.deepEqual(udp, { error: "EPERM" });
    assert.deepEqual(probe(layout, ports, connectCode({ host: "1.1.1.1", port: 53 })), { error: "EPERM" });
  });

  test("(c) cannot spawn /bin/sh, or any process (no fork, no exec)", () => {
    const answer = probe(layout, ports, `
      const cp = require("node:child_process");
      const tryIt = (f) => { try { f(); return "allowed"; } catch (e) { return e.code; } };
      return {
        sh: tryIt(() => cp.execFileSync("/bin/sh", ["-c", "echo pwned"])),
        shell: tryIt(() => cp.execSync("echo pwned")),
        node: tryIt(() => cp.execFileSync(process.execPath, ["-e", "1"])),
      };`);
    assert.deepEqual(answer, { sh: "EPERM", shell: "EPERM", node: "EPERM" });
  });

  test("(d) can read the release (also through current/) and its env dir", () => {
    const answer = probe(layout, ports, `
      const fs = require("node:fs");
      return {
        direct: fs.readFileSync(${JSON.stringify(join(layout.release, "marker.txt"))}, "utf8"),
        viaCurrent: fs.readFileSync(${JSON.stringify(join(layout.current, "marker.txt"))}, "utf8"),
        env: fs.readFileSync(${JSON.stringify(join(layout.env, "api.env"))}, "utf8").trim(),
      };`);
    assert.deepEqual(answer, { direct: "release file", viaCurrent: "release file", env: "X='1'" });
  });

  test("(d) can write its state dir", () => {
    const file = join(layout.state, "runtime", "probe.txt");
    assert.deepEqual(probe(layout, ports, `require("node:fs").writeFileSync(${JSON.stringify(file)}, "ok"); return "written";`), "written");
  });

  test("(d) can bind 127.0.0.1 on the API and web ports and the web side can reach the API", () => {
    const answer = probe(layout, ports, `
      const http = require("node:http");
      const listen = (port) => new Promise((done, fail) => { const s = http.createServer((q, r) => r.end("pong " + port)); s.once("error", fail); s.listen(port, "127.0.0.1", () => done(s)); });
      const api = await listen(${ports.apiPort});
      const web = await listen(${ports.webPort});
      const body = await (await fetch("http://127.0.0.1:${ports.apiPort}/")).text();
      api.close(); web.close();
      return body;`);
    assert.equal(answer, `pong ${ports.apiPort}`);
  });

  // SBPL's "localhost:<port>" also matches 0.0.0.0:<port> (and LAN/tailnet
  // addresses), so the two demo ports themselves can be bound on every
  // interface; the pf anchor (nervix-demo.pf.conf, pf.test.mjs) drops that traffic.
  test("(d) cannot bind any port other than the two demo ports", async () => {
    const other = await freePort();
    const answer = probe(layout, ports, `
      const net = require("node:net");
      const bind = (port, host) => new Promise((done) => { const s = net.createServer(); s.once("error", (e) => done(e.code)); s.listen(port, host, () => { s.close(); done("bound"); }); });
      return { loopback: await bind(${other}, "127.0.0.1"), any: await bind(${other}, "0.0.0.0"), udp: await new Promise((done) => { const u = require("node:dgram").createSocket("udp4"); u.once("error", (e) => done(e.code)); u.bind(${other}, "0.0.0.0", () => { u.close(); done("bound"); }); }) };`);
    assert.deepEqual(answer, { loopback: "EPERM", any: "EPERM", udp: "EPERM" });
  });

  test("(d) can connect to its own Postgres socket in state/pgsock", () => {
    assert.deepEqual(probe(layout, ports, connectCode({ path: layout.socket })), { connected: true });
  });

  test("the sandboxed Postgres serves its socket and listens on no TCP port", () => {
    assert.equal(psql(layout, ["-d", "postgres", "-c", "SHOW listen_addresses"]).stdout.trim(), "");
    assert.equal(psql(layout, ["-d", "postgres", "-c", "SHOW unix_socket_permissions"]).stdout.trim(), "0700");
    const hba = psql(layout, ["-d", "postgres", "-c", "SELECT type, auth_method FROM pg_hba_file_rules ORDER BY line_number"]).stdout.trim();
    assert.equal(hba, "local|peer");
  });

  test("the sandboxed Postgres (a superuser session) cannot run programs or read /Users", () => {
    const program = psql(layout, ["-d", "postgres", "-c", "COPY (SELECT 1) TO PROGRAM 'echo pwned'"]);
    assert.notEqual(program.status, 0);
    // popen's /bin/sh is denied by the profile, so the "program" never runs.
    assert.match(program.stderr, /program "echo pwned" failed/);
    const file = psql(layout, ["-d", "postgres", "-c", `SELECT pg_read_file('${HOME_FILE}')`]);
    assert.notEqual(file.status, 0);
    assert.match(file.stderr, /Operation not permitted|permission denied/i);
    const stat = psql(layout, ["-d", "postgres", "-c", `SELECT (pg_stat_file('${HOME_FILE}')).size`]);
    assert.notEqual(stat.status, 0, "pg_stat_file must not see the size of a file under /Users");
    assert.match(stat.stderr, /Operation not permitted|permission denied/i);
    const own = psql(layout, ["-d", "postgres", "-c", "SELECT length(pg_read_file('PG_VERSION')) > 0"]);
    assert.equal(own.stdout.trim(), "t", own.stderr);
  });
});
