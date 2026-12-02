/**
 * Throwaway Postgres databases for integration tests (local socket only).
 * Each database is uniquely named, gets every migration, and is dropped by the
 * caller. The development database is never touched.
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(HERE, "..", "..", "db", "migrations");
export const PG_HOST = process.env.PGHOST ?? "/tmp";

export function pgAvailable(host = PG_HOST) {
  try {
    execFileSync("psql", ["-h", host, "-d", "postgres", "-Atc", "select 1"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

export function throwawayDbName(prefix = "nervix_world_t") {
  const safe = String(prefix).replace(/[^a-z0-9_]/gi, "_").toLowerCase();
  return `${safe}_${process.pid}_${Date.now().toString(36)}`;
}

export function databaseUrl(name, host = PG_HOST) {
  return `postgres:///${name}?host=${encodeURIComponent(host)}`;
}

export function migrationFiles(dir = MIGRATIONS_DIR) {
  return readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
}

/** Creates a uniquely named database with every migration applied. */
export function createThrowawayDb({ prefix, host = PG_HOST } = {}) {
  const name = throwawayDbName(prefix);
  execFileSync("createdb", ["-h", host, name]);
  try {
    for (const file of migrationFiles()) {
      execFileSync("psql", ["-h", host, "-d", name, "-v", "ON_ERROR_STOP=1", "-q", "-f", join(MIGRATIONS_DIR, file)], { stdio: "pipe" });
    }
  } catch (error) {
    dropThrowawayDb(name, host);
    throw error;
  }
  return Object.freeze({ name, url: databaseUrl(name, host), drop: () => dropThrowawayDb(name, host) });
}

/** How long a drop waits for the database's sessions to close by themselves, and how often it looks. */
export const DRAIN_WAIT_MS = 3000;
const DRAIN_STEP_MS = 25;

/** Sessions still connected to `name` (asked of the `postgres` database, so this call is not counted). */
export function openSessions(name, host = PG_HOST) {
  const out = execFileSync("psql", ["-h", host, "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1", "-v", `db=${name}`], {
    input: "SELECT count(*) FROM pg_stat_activity WHERE datname = :'db';\n",
    stdio: ["pipe", "pipe", "pipe"],
  });
  return Number(out.toString().trim());
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Waits until nothing is connected to `name`, at most `timeoutMs`. True when it drained.
 *
 * `pool.end()` resolves once the pool has let go of its clients, a moment before their backends
 * have exited. A forced drop in that moment kills those backends, and each sends its client
 * "terminating connection due to administrator command": an error on a client nobody is listening
 * to any more, after the test has ended, which node:test reports as the whole file failing. It
 * failed CI about once in a dozen runs. Waiting the few milliseconds for the sessions to close
 * lets the drop find an empty database.
 */
export function drainSessions(name, { host = PG_HOST, timeoutMs = DRAIN_WAIT_MS } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (openSessions(name, host) === 0) return true;
    if (Date.now() >= deadline) return false;
    pause(DRAIN_STEP_MS);
  }
}

/** Drops a throwaway database once its sessions have closed; a session that never closes is forced out. */
export function dropThrowawayDb(name, host = PG_HOST) {
  drainSessions(name, { host });
  execFileSync("dropdb", ["-h", host, "--if-exists", "--force", name]);
}
