/**
 * restore-data.sh: the reverse copy (demo cluster -> shared cluster) treats the
 * demo database as UNTRUSTED. Two temp clusters owned by the test user: the
 * "demo" one (sandboxed, as in production) and a stand-in for the shared one
 * (unsandboxed, trust auth, the test user is its superuser), so a dump that
 * smuggled code into the restore would really run a program there.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { DEPLOY_DIR, ISO_DIR, makeRoot, PG_BIN, PG_BINDIR, PG_PORT, psql, removeRoot, startCluster } from "./helpers.mjs";

const skip = PG_BIN ? false : "postgresql@16 is not installed";
const DB = "nervix_world_demo";
const ROLE = "nervix_demo_restore";
const ME = userInfo().username;

const MIGRATIONS = Object.freeze({
  "001_init.sql": `
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
    CREATE TABLE users (id text PRIMARY KEY, email text NOT NULL);
    CREATE TABLE sessions (id bigserial PRIMARY KEY, user_id text NOT NULL REFERENCES users(id));`,
  "002_notes.sql": `
    CREATE TABLE notes (id text PRIMARY KEY DEFAULT encode(gen_random_bytes(4), 'hex'), body text);`,
});

const one = (layout, db, sql) => {
  const r = psql(layout, ["-d", db, "-c", sql]);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

describe("restore-data.sh (untrusted demo data back into the shared cluster)", { skip }, () => {
  let demo;
  let shared;
  let demoPg;
  let sharedPg;
  let work;
  let release;
  let mark;

  const restore = (extra = [], env = {}) => spawnSync("bash", [join(ISO_DIR, "restore-data.sh"),
    "--pg-bindir", PG_BINDIR, "--migrations-from", release,
    "--src-host", demo.pgsock, "--src-port", String(PG_PORT), "--src-db", DB,
    "--dst-host", shared.pgsock, "--dst-port", String(PG_PORT), "--dst-db", DB,
    "--dst-admin-role", ME, "--restore-role", ROLE, ...extra,
  ], { encoding: "utf8", env: { ...process.env, ...env } });
  const sharedDbs = () => one(shared, "postgres", `SELECT string_agg(datname, ',' ORDER BY datname) FROM pg_database WHERE datname LIKE '${DB}%'`);

  before(async () => {
    demo = makeRoot();
    shared = makeRoot();
    demoPg = await startCluster(demo);
    sharedPg = await startCluster(shared, { sandboxed: false, trust: true });
    work = mkdtempSync("/private/tmp/nxiso-restore-");
    mark = join(work, "MARK");
    release = join(work, "release");
    mkdirSync(join(release, "server", "db", "migrations"), { recursive: true });
    for (const [name, sql] of Object.entries(MIGRATIONS)) writeFileSync(join(release, "server", "db", "migrations", name), sql);

    // The demo database: the trusted migrations, then data, then what a
    // compromised demo (superuser of its own cluster) adds to its schema.
    one(demo, "postgres", `CREATE DATABASE ${DB}`);
    const migrate = spawnSync("bash", ["-c", 'set -euo pipefail; source "$1"; deploy_apply_migrations "$2" psql -h "$3" -p "$4" -d "$5"',
      "_", join(DEPLOY_DIR, "lib.sh"), release, demo.pgsock, String(PG_PORT), DB], { encoding: "utf8" });
    assert.equal(migrate.status, 0, migrate.stderr);
    const setup = psql(demo, ["-d", DB], { input: `
      INSERT INTO users SELECT 'usr_' || g, 'u' || g || '@example.com' FROM generate_series(1, 120) g;
      INSERT INTO sessions (user_id) SELECT 'usr_' || g FROM generate_series(1, 30) g;
      INSERT INTO notes (body) SELECT 'note ' || g FROM generate_series(1, 7) g;
      -- The attack: runs a program, but only inside the shared cluster.
      CREATE FUNCTION public.f(text) RETURNS boolean LANGUAGE plpgsql VOLATILE AS $f$
      BEGIN
        IF current_setting('unix_socket_directories') = '${shared.pgsock}' THEN
          EXECUTE format('COPY (SELECT current_user) TO PROGRAM %L', 'cat > ${mark}');
        END IF;
        RETURN true;
      END $f$;
      ALTER TABLE users ADD CONSTRAINT evil CHECK (public.f(email));
      CREATE TABLE attacker_extra (x int);
      INSERT INTO attacker_extra VALUES (1);
    ` });
    assert.equal(setup.status, 0, setup.stderr);

    // The shared cluster's database as of the migration, owned by the admin (superuser) role.
    one(shared, "postgres", `CREATE DATABASE ${DB}`);
    one(shared, DB, "CREATE TABLE users (id text PRIMARY KEY, email text); INSERT INTO users VALUES ('usr_old', 'old@example.com')");
  });

  after(async () => {
    await demoPg?.stop();
    await sharedPg?.stop();
    if (demo) removeRoot(demo);
    if (shared) removeRoot(shared);
    if (work) rmSync(work, { recursive: true, force: true });
  });

  test("control: the probe is live (a plain pg_dump | pg_restore as superuser runs the program)", () => {
    one(shared, "postgres", "CREATE DATABASE probe_control");
    const dump = spawnSync(`${PG_BINDIR}/pg_dump`, ["-h", demo.pgsock, "-p", String(PG_PORT), "-d", DB, "-Fc", "--no-owner", "--no-acl"]);
    assert.equal(dump.status, 0, String(dump.stderr));
    spawnSync(`${PG_BINDIR}/pg_restore`, ["-h", shared.pgsock, "-p", String(PG_PORT), "-d", "probe_control", "--no-owner", "--no-acl"], { input: dump.stdout });
    assert.ok(existsSync(mark), "the CHECK constraint ran COPY ... TO PROGRAM in the shared stand-in");
    assert.equal(readFileSync(mark, "utf8").trim(), ME);
    rmSync(mark);
    one(shared, "postgres", "DROP DATABASE probe_control");
  });

  test("a full dump (FUNCTION, CONSTRAINT, ... entries) is rejected before anything is restored", () => {
    // A pg_dump that ignores --data-only: what a dump with smuggled DDL looks like.
    const wrapper = join(work, "pg_dump_full");
    writeFileSync(wrapper, `#!/bin/bash\nargs=()\nfor a in "$@"; do case "$a" in --data-only|-t|public.*) ;; *) args+=("$a") ;; esac; done\nexec "${PG_BINDIR}/pg_dump" "\${args[@]}"\n`);
    chmodSync(wrapper, 0o755);
    const before = sharedDbs();
    const result = restore([], { NERVIX_RESTORE_PG_DUMP: wrapper });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /refusing the demo dump: it has entries other than table and sequence data/);
    assert.match(result.stderr, /FUNCTION public f/);
    assert.ok(!existsSync(mark), "no program ran");
    assert.equal(sharedDbs(), before, "the shared databases are as before (the staging copy is dropped)");
    assert.equal(one(shared, DB, "SELECT string_agg(id, ',') FROM users"), "usr_old");
  });

  test("restores only the data, into the trusted schema, as a NOSUPERUSER role; nothing runs", () => {
    const result = restore();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /verified: 3 tables, 157 rows, every count matches/);
    assert.ok(!existsSync(mark), "the attacker's CHECK function never ran");
    assert.equal(one(shared, DB, "SELECT count(*) FROM users"), "120");
    assert.equal(one(shared, DB, "SELECT count(*) FROM sessions"), "30");
    assert.equal(one(shared, DB, "SELECT count(*) FROM notes"), "7");
    // Only the trusted schema: none of the attacker's objects came along.
    assert.equal(one(shared, DB, "SELECT count(*) FROM pg_proc WHERE proname = 'f'"), "0");
    assert.equal(one(shared, DB, "SELECT count(*) FROM pg_constraint WHERE conname = 'evil'"), "0");
    assert.equal(one(shared, DB, "SELECT to_regclass('public.attacker_extra') IS NULL"), "t");
    // Sequences carried over (the next id continues after the restored ones).
    assert.equal(one(shared, DB, "SELECT nextval('sessions_id_seq') > 30"), "t");
    // The ledger is the release's own, and the database and tables belong to the admin role.
    assert.equal(one(shared, DB, "SELECT string_agg(filename, ',' ORDER BY filename) FROM nervix_deploy_migrations"), "001_init.sql,002_notes.sql");
    assert.equal(one(shared, "postgres", `SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = '${DB}'`), ME);
    // The restore role: no superuser, owns nothing, keeps no privilege on the data.
    assert.equal(one(shared, "postgres", `SELECT rolsuper::text || rolcreatedb::text || rolcreaterole::text || rolbypassrls::text FROM pg_roles WHERE rolname = '${ROLE}'`), "falsefalsefalsefalse");
    assert.equal(one(shared, DB, `SELECT count(*) FROM pg_class WHERE relowner = '${ROLE}'::regrole`), "0");
    assert.equal(one(shared, DB, `SELECT has_table_privilege('${ROLE}', 'public.users', 'INSERT')::text`), "false");
    // The previous shared copy is kept under another name.
    const kept = one(shared, "postgres", `SELECT datname FROM pg_database WHERE datname LIKE '${DB}_before_%'`);
    assert.match(kept, /^nervix_world_demo_before_\d{14}$/);
    assert.equal(one(shared, kept, "SELECT string_agg(id, ',') FROM users"), "usr_old");
    assert.equal(one(shared, "postgres", `SELECT count(*) FROM pg_database WHERE datname LIKE '${DB}_restore_%'`), "0");
  });

  test("refuses a restore role that is a superuser (or can create databases or roles)", () => {
    one(shared, "postgres", `ALTER ROLE ${ROLE} SUPERUSER`);
    try {
      const result = restore();
      assert.equal(result.status, 1);
      assert.match(result.stderr, /role nervix_demo_restore exists with more than LOGIN/);
      assert.ok(!existsSync(mark));
    } finally {
      one(shared, "postgres", `ALTER ROLE ${ROLE} NOSUPERUSER`);
    }
  });

  test("refuses when the demo's migration ledger differs from the release's migrations", () => {
    one(demo, DB, "INSERT INTO nervix_deploy_migrations (filename) VALUES ('999_unknown.sql')");
    try {
      const before = sharedDbs();
      const result = restore();
      assert.equal(result.status, 1);
      assert.match(result.stderr, /the demo database's migrations differ from the release's/);
      assert.equal(sharedDbs(), before);
    } finally {
      one(demo, DB, "DELETE FROM nervix_deploy_migrations WHERE filename = '999_unknown.sql'");
    }
  });

  test("rejects bad names, the same cluster twice and missing arguments", () => {
    const base = ["--migrations-from", "/x", "--src-host", "/a", "--src-port", "1", "--dst-host", "/b", "--dst-port", "1", "--dst-admin-role", "a", "--restore-role", "r"];
    assert.match(spawnSync("bash", [join(ISO_DIR, "restore-data.sh"), ...base, "--src-db", "a;b", "--dst-db", "c"], { encoding: "utf8" }).stderr, /must match/);
    assert.match(spawnSync("bash", [join(ISO_DIR, "restore-data.sh"), "--migrations-from", "/x", "--src-host", "/a", "--src-port", "1", "--src-db", "a", "--dst-host", "/a", "--dst-port", "1", "--dst-db", "a", "--dst-admin-role", "a", "--restore-role", "r"], { encoding: "utf8" }).stderr, /same cluster/);
    assert.match(spawnSync("bash", [join(ISO_DIR, "restore-data.sh"), "--src-host", "/a"], { encoding: "utf8" }).stderr, /missing --src-port/);
  });
});
