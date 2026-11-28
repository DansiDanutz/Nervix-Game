/**
 * pg-init.sh and migrate-db.sh against two temp clusters owned by the test
 * user (never the shared cluster): one plays the shared source, the other the
 * demo destination.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ISO_DIR, makeRoot, PG_BIN, PG_BINDIR, PG_PORT, psql, removeRoot, startCluster } from "./helpers.mjs";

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

  test("refuses to overwrite a populated destination without --replace", () => {
    const result = migrate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /already has tables; use --replace/);
  });

  test("--replace keeps the previous destination under another name (reverse direction)", () => {
    psql(dst, ["-d", DB, "-c", "INSERT INTO users VALUES ('usr_new', 'new@example.com')"]);
    const result = migrate(["--replace"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`kept the previous destination database as ${DB}_before_\\d{14}`));
    const kept = psql(dst, ["-d", "postgres", "-c", `SELECT datname FROM pg_database WHERE datname LIKE '${DB}_before_%'`]).stdout.trim();
    assert.ok(kept, "the replaced database still exists");
    assert.equal(psql(dst, ["-d", kept, "-c", "SELECT count(*) FROM users"]).stdout.trim(), "251");
    assert.equal(count(dst, "users"), "250");
  });

  test("rejects bad names, same-cluster copies and missing arguments", () => {
    assert.match(runScript("migrate-db.sh", ["--src-host", "/x", "--src-port", "1", "--src-db", "a;b", "--dst-host", "/y", "--dst-port", "1", "--dst-db", "c"]).stderr, /must match/);
    assert.match(runScript("migrate-db.sh", ["--src-host", "/x", "--src-port", "1", "--src-db", "a", "--dst-host", "/x", "--dst-port", "1", "--dst-db", "b"]).stderr, /same cluster/);
    assert.match(runScript("migrate-db.sh", ["--src-host", "/x"]).stderr, /missing --src-port/);
  });
});
