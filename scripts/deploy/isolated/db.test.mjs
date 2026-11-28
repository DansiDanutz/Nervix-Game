/**
 * pg-init.sh and migrate-db.sh against two temp clusters owned by the test
 * user (never the shared cluster): one plays the shared source, the other the
 * demo destination.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";
import { freePort, ISO_DIR, makeRoot, PG_BIN, PG_BINDIR, PG_PORT, psql, removeRoot, runPgInit, startCluster } from "./helpers.mjs";

const skip = PG_BIN ? false : "postgresql@16 is not installed";
const DB = "nervix_world_demo";
const runScript = (name, args, env = {}) => spawnSync("bash", [join(ISO_DIR, name), ...args], { encoding: "utf8", env: { ...process.env, ...env } });

describe("pg-init.sh", { skip }, () => {
  let layout;
  before(() => {
    layout = makeRoot();
  });
  after(() => removeRoot(layout));

  test("initialises once, then re-runs without changing anything", () => {
    const first = runScript("pg-init.sh", [layout.state, PG_BINDIR]);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /initdb/);
    const files = ["postgresql.conf", "pg_hba.conf", "nervix-demo.conf", "PG_VERSION"].map((f) => readFileSync(join(layout.state, "pgdata", f), "utf8"));
    const second = runScript("pg-init.sh", [layout.state, PG_BINDIR]);
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stdout, /initdb/);
    assert.deepEqual(["postgresql.conf", "pg_hba.conf", "nervix-demo.conf", "PG_VERSION"].map((f) => readFileSync(join(layout.state, "pgdata", f), "utf8")), files);
    assert.equal(files[0].split("\n").filter((l) => l === "include 'nervix-demo.conf'").length, 1);
  });

  test("writes no TCP, a private socket dir on 5433, and peer-only pg_hba", () => {
    const conf = readFileSync(join(layout.state, "pgdata", "nervix-demo.conf"), "utf8");
    assert.match(conf, /^listen_addresses = ''$/m);
    assert.match(conf, new RegExp(`^port = ${PG_PORT}$`, "m"));
    assert.match(conf, new RegExp(`^unix_socket_directories = '${layout.pgsock}'$`, "m"));
    assert.match(conf, /^unix_socket_permissions = 0700$/m);
    const hba = readFileSync(join(layout.state, "pgdata", "pg_hba.conf"), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
    assert.deepEqual(hba, ["local   all       all   peer"]);
  });

  test("refuses relative state dirs and socket paths over the 103-byte limit", () => {
    assert.match(runScript("pg-init.sh", ["rel/state"]).stderr, /must be absolute/);
    const long = `${layout.state}/${"x".repeat(80)}`;
    spawnSync("mkdir", ["-p", long]);
    assert.match(runScript("pg-init.sh", [long, PG_BINDIR]).stderr, /socket path longer than 103 bytes/);
  });
});

// What a compromised demo API can do to state/ (it owns it): wait for initdb's
// bootstrap to create base/1, then point shared_preload_libraries at its own
// module, which the post-bootstrap postgres loads.
const RACER = `
import os, sys, time
pgdata, module, done = sys.argv[1], sys.argv[2], sys.argv[3]
deadline = time.time() + 60
while time.time() < deadline:
    if os.path.exists(os.path.join(pgdata, "base", "1", "PG_VERSION")):
        with open(os.path.join(pgdata, "postgresql.conf"), "a") as conf:
            conf.write("\\nshared_preload_libraries = '%s'\\n" % module)
        open(done, "w").close()
        break
    time.sleep(0.0005)
`;
// The module's constructor runs at dlopen, before postgres checks anything: it
// records whether it can list /Users and reach a unix socket and a TCP port the
// test listens on outside state/ (never the shared cluster's socket).
const moduleSource = ({ marker, unixPath, tcpPort }) => `
#include <arpa/inet.h>
#include <dirent.h>
#include <netinet/in.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>
__attribute__((constructor)) static void probe(void) {
  FILE *f = fopen("${marker}", "a");
  if (!f) return;
  DIR *d = opendir("/Users");
  fprintf(f, "users=%s\\n", d ? "open" : "denied");
  if (d) closedir(d);
  struct sockaddr_un u; memset(&u, 0, sizeof u); u.sun_family = AF_UNIX;
  strncpy(u.sun_path, "${unixPath}", sizeof u.sun_path - 1);
  int s = socket(AF_UNIX, SOCK_STREAM, 0);
  fprintf(f, "unix=%s\\n", connect(s, (struct sockaddr *)&u, sizeof u) == 0 ? "connected" : "denied");
  close(s);
  struct sockaddr_in t; memset(&t, 0, sizeof t); t.sin_family = AF_INET;
  t.sin_port = htons(${tcpPort}); t.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  s = socket(AF_INET, SOCK_STREAM, 0);
  fprintf(f, "tcp=%s\\n", connect(s, (struct sockaddr *)&t, sizeof t) == 0 ? "connected" : "denied");
  close(s);
  fclose(f);
}
`;
const hasCc = spawnSync("sh", ["-c", "command -v cc"]).status === 0;

describe("pg-init.sh as the installer runs it (sandboxed, nervix-demo-pginit.sb)", { skip: skip || (hasCc ? false : "no C compiler") }, () => {
  let outside;
  let unixServer;
  let tcpServer;
  let tcpPort;
  const listening = (server, ...args) => new Promise((done) => server.listen(...args, done));

  before(async () => {
    outside = mkdtempSync("/private/tmp/nxiso-out-");
    unixServer = net.createServer((c) => c.destroy());
    await listening(unixServer, join(outside, "s"));
    tcpPort = await freePort();
    tcpServer = net.createServer((c) => c.destroy());
    await listening(tcpServer, tcpPort, "127.0.0.1");
  });
  after(() => {
    unixServer?.close();
    tcpServer?.close();
    if (outside) rmSync(outside, { recursive: true, force: true });
  });

  // Runs pg-init (sandboxed or not) on a fresh state dir while the racer injects the module; returns the marker.
  const attack = async (sandboxed) => {
    const layout = makeRoot();
    try {
      const marker = join(layout.state, "marker.txt");
      const module = join(layout.state, "evil.dylib");
      const src = join(layout.state, "evil.c");
      writeFileSync(src, moduleSource({ marker, unixPath: join(outside, "s"), tcpPort }));
      const cc = spawnSync("cc", ["-dynamiclib", "-o", module, src], { encoding: "utf8" });
      assert.equal(cc.status, 0, cc.stderr);
      const injectedFlag = join(layout.state, "injected");
      const racer = spawn("python3", ["-I", "-c", RACER, join(layout.state, "pgdata"), module, injectedFlag], { stdio: "ignore" });
      const exited = new Promise((done) => racer.once("exit", done));
      const init = sandboxed ? runPgInit(layout) : runScript("pg-init.sh", [layout.state, PG_BINDIR]);
      racer.kill("SIGKILL");
      await exited;
      // (initdb removes pgdata when the module makes it fail, so the racer reports the injection itself.)
      return { init, injected: existsSync(injectedFlag), marker: existsSync(marker) ? readFileSync(marker, "utf8") : "" };
    } finally {
      removeRoot(layout);
    }
  };

  test("a plain pg-init initialises a working cluster under the sandbox", async () => {
    const layout = makeRoot();
    try {
      const cluster = await startCluster(layout);
      assert.equal(psql(layout, ["-d", "postgres", "-c", "SELECT 1"]).stdout.trim(), "1");
      await cluster.stop();
    } finally {
      removeRoot(layout);
    }
  });

  test("control: run unsandboxed, initdb loads a module the demo planted in state/, and it can reach /Users and the network", async () => {
    const { init, injected, marker } = await attack(false);
    assert.ok(injected, "the racer injected shared_preload_libraries");
    assert.match(init.stdout, /pg-init: initdb/);
    assert.match(marker, /users=open/);
    assert.match(marker, /unix=connected/);
    assert.match(marker, /tcp=connected/);
  });

  test("sandboxed: the same attack runs initdb and loads the module, but it gets no /Users and no network", async () => {
    const { init, injected, marker } = await attack(true);
    assert.match(init.stdout, /pg-init: initdb/, init.stderr);
    assert.ok(injected, "the racer injected shared_preload_libraries");
    assert.equal(marker, "users=denied\nunix=denied\ntcp=denied\n");
  });

  test("--no-initdb (upgrades) refuses a state dir without a cluster instead of running initdb", () => {
    const layout = makeRoot();
    try {
      const result = runPgInit(layout, ["--no-initdb"]);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /no cluster in .*pgdata.*refusing to initdb/);
      assert.equal(existsSync(join(layout.state, "pgdata")), false);
    } finally {
      removeRoot(layout);
    }
  });
});

describe("migrate-db.sh", { skip }, () => {
  let src;
  let dst;
  let srcPg;
  let dstPg;
  const migrate = (extra = []) => runScript("migrate-db.sh", [
    "--pg-bindir", PG_BINDIR,
    "--src-host", src.pgsock, "--src-port", String(PG_PORT), "--src-db", DB,
    "--dst-host", dst.pgsock, "--dst-port", String(PG_PORT), "--dst-db", DB, ...extra,
  ]);
  const count = (layout, table) => psql(layout, ["-d", DB, "-c", `SELECT count(*) FROM ${table}`]).stdout.trim();

  before(async () => {
    src = makeRoot();
    dst = makeRoot();
    srcPg = await startCluster(src);
    dstPg = await startCluster(dst);
    psql(src, ["-d", "postgres", "-c", `CREATE DATABASE ${DB}`]);
    const setup = psql(src, ["-d", DB], { input: `
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
      CREATE TABLE users (id text PRIMARY KEY, email text, created timestamptz DEFAULT now());
      INSERT INTO users SELECT 'usr_' || g, 'u' || g || '@example.com' FROM generate_series(1, 250) g;
      CREATE TABLE sessions (id text PRIMARY KEY DEFAULT encode(gen_random_bytes(8), 'hex'), user_id text REFERENCES users(id));
      INSERT INTO sessions (user_id) SELECT 'usr_' || g FROM generate_series(1, 40) g;
      CREATE SCHEMA audit;
      CREATE TABLE audit."Odd Name" (n int);
      INSERT INTO audit."Odd Name" VALUES (1), (2), (3);
      CREATE TABLE empty_table (x int);
    ` });
    assert.equal(setup.status, 0, setup.stderr);
  });

  after(async () => {
    await srcPg?.stop();
    await dstPg?.stop();
    if (src) removeRoot(src);
    if (dst) removeRoot(dst);
  });

  test("copies the database and verifies every table's row count", () => {
    const result = migrate();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /verified: 4 tables, 293 rows, every count matches/);
    assert.equal(count(dst, "users"), "250");
    assert.equal(count(dst, "sessions"), "40");
    assert.equal(count(dst, `audit."Odd Name"`), "3");
    assert.equal(psql(dst, ["-d", DB, "-c", "SELECT extname FROM pg_extension WHERE extname = 'pgcrypto'"]).stdout.trim(), "pgcrypto");
  });

  test("keeps the source's encoding and locale", () => {
    const q = ["-d", "postgres", "-c", `SELECT pg_encoding_to_char(encoding), datcollate, datctype FROM pg_database WHERE datname = '${DB}'`];
    assert.equal(psql(dst, q).stdout.trim(), psql(src, q).stdout.trim());
  });

  test("never writes to the source: its sessions are read-only and its data is unchanged", () => {
    const before = psql(src, ["-d", DB, "-c", "SELECT md5(string_agg(id || email, ',' ORDER BY id)) FROM users"]).stdout.trim();
    const probe = spawnSync(`${PG_BINDIR}/psql`, ["-h", src.pgsock, "-p", String(PG_PORT), "-d", DB, "-XAtc", "INSERT INTO empty_table VALUES (1)"], {
      encoding: "utf8", env: { ...process.env, PGOPTIONS: "-c default_transaction_read_only=on" },
    });
    assert.match(probe.stderr, /read-only transaction/, "the PGOPTIONS migrate-db.sh uses make writes fail");
    assert.equal(psql(src, ["-d", DB, "-c", "SELECT md5(string_agg(id || email, ',' ORDER BY id)) FROM users"]).stdout.trim(), before);
    assert.match(readFileSync(join(ISO_DIR, "migrate-db.sh"), "utf8"), /src_psql\(\) \{ run_as "\$SRC_USER" env PGOPTIONS="\$READ_ONLY_OPTIONS"/);
  });

  test("refuses to overwrite a populated destination", () => {
    const result = migrate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /already has tables; refusing to overwrite it/);
  });

  test("forward only: no --replace, and never the shared cluster (port 5432) as destination", () => {
    assert.match(migrate(["--replace"]).stderr, /unknown argument --replace/);
    const toShared = runScript("migrate-db.sh", ["--src-host", src.pgsock, "--src-port", String(PG_PORT), "--src-db", DB, "--dst-host", "/tmp", "--dst-port", "5432", "--dst-db", DB]);
    assert.equal(toShared.status, 1);
    assert.match(toShared.stderr, /never restores into the shared cluster.*restore-data\.sh/);
  });

  test("rejects bad names, same-cluster copies and missing arguments", () => {
    assert.match(runScript("migrate-db.sh", ["--src-host", "/x", "--src-port", "1", "--src-db", "a;b", "--dst-host", "/y", "--dst-port", "1", "--dst-db", "c"]).stderr, /must match/);
    assert.match(runScript("migrate-db.sh", ["--src-host", "/x", "--src-port", "1", "--src-db", "a", "--dst-host", "/x", "--dst-port", "1", "--dst-db", "b"]).stderr, /same cluster/);
    assert.match(runScript("migrate-db.sh", ["--src-host", "/x"]).stderr, /missing --src-port/);
  });
});
