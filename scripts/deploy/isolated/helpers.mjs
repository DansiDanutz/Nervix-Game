/**
 * Helpers for the isolated-deploy tests (not a test file itself).
 *
 * Every test runs WITHOUT root: a temp tree under /private/tmp/nxiso-* stands
 * in for /usr/local/nervix-demo (unix socket paths must stay under 104
 * bytes, so not the session scratch dir), its Postgres cluster belongs to the
 * user running the tests, and both sandbox profiles get that tree as their
 * parameters. Nothing here touches the shared cluster, the running demo or
 * its ports: test ports are picked free at run time.
 */

import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ISO_DIR = dirname(fileURLToPath(import.meta.url));
export const DEPLOY_DIR = dirname(ISO_DIR);
export const BREW = "/opt/homebrew";
export const NODE_BIN = realpathSync(process.execPath);
export const PG_BINDIR = `${BREW}/opt/postgresql@16/bin`;
export const PG_BIN = existsSync(`${PG_BINDIR}/postgres`) ? realpathSync(`${PG_BINDIR}/postgres`) : null;
export const PG_PORT = 5433;
export const RUNTIME_FILES = Object.freeze(["nervix-demo.sb", "nervix-demo-pg.sb", "nervix-demo-pginit.sb", "openssl.cnf", "launcher.mjs", "pg-init.sh", "nervix-demo.pf.conf", "pf-anchor.sh"]);
export const SHARED_PG_SOCKET = "/tmp/.s.PGSQL.5432";
const SOCKET_WAIT_MS = 20_000;
const POLL_MS = 200;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A free loopback TCP port (listen on 0, read it, close). */
export function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

/**
 * A temp stand-in for /usr/local/nervix-demo. With `stageFrom`, the release
 * is staged from that built checkout by stage-release.sh; otherwise it holds
 * only the isolated runtime files.
 */
export function makeRoot({ stageFrom } = {}) {
  const root = realpathSync(mkdtempSync("/private/tmp/nxiso-"));
  const layout = Object.freeze({
    root,
    releases: join(root, "releases"),
    release: join(root, "releases", "r1"),
    current: join(root, "current"),
    state: join(root, "state"),
    env: join(root, "env"),
    pgsock: join(root, "state", "pgsock"),
    socket: join(root, "state", "pgsock", `.s.PGSQL.${PG_PORT}`),
  });
  mkdirSync(layout.releases, { recursive: true });
  if (stageFrom) {
    const staged = spawnSync("bash", [join(ISO_DIR, "stage-release.sh"), stageFrom, layout.release], { encoding: "utf8" });
    if (staged.status !== 0) throw new Error(`stage-release failed: ${staged.stderr}`);
  } else {
    mkdirSync(layout.release, { recursive: true });
    for (const f of RUNTIME_FILES) cpSync(join(ISO_DIR, f), join(layout.release, f));
  }
  symlinkSync("releases/r1", layout.current);
  for (const d of [layout.state, layout.pgsock, join(root, "state", "logs"), join(root, "state", "runtime"), layout.env]) mkdirSync(d, { recursive: true, mode: 0o700 });
  return layout;
}

export const removeRoot = (layout) => rmSync(layout.root, { recursive: true, force: true });

/** sandbox-exec arguments for nervix-demo.sb, exactly as the daemon plists pass them. */
export function nodeSandboxArgs(layout, { apiPort, webPort }) {
  return [
    "-f", join(layout.current, "nervix-demo.sb"),
    "-D", `RELEASES=${layout.releases}`, "-D", `CURRENT=${layout.current}`, "-D", `STATE=${layout.state}`,
    "-D", `ENV_DIR=${layout.env}`, "-D", `NODE_BIN=${NODE_BIN}`, "-D", `BREW=${BREW}`,
    "-D", `API_PORT=${apiPort}`, "-D", `WEB_PORT=${webPort}`,
  ];
}

/** The minimal environment the sandboxed services get (no secrets, no PATH tools needed). */
export function serviceEnv(layout, extra = {}) {
  return {
    HOME: join(layout.state, "runtime"),
    USER: process.env.USER ?? "",
    LC_ALL: "en_US.UTF-8",
    OPENSSL_CONF: join(layout.current, "openssl.cnf"),
    SSL_CERT_FILE: `${BREW}/etc/ca-certificates/cert.pem`,
    ...extra,
  };
}

/** Runs `node -e code` under nervix-demo.sb; resolves { status, stdout, stderr }. */
export function runSandboxedNode(layout, ports, code, { env = {}, args = [] } = {}) {
  const result = spawnSync("/usr/bin/sandbox-exec", [...nodeSandboxArgs(layout, ports), NODE_BIN, "-e", code, ...args], {
    cwd: layout.release,
    env: serviceEnv(layout, env),
    encoding: "utf8",
    timeout: 30_000,
  });
  return Object.freeze({ status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() });
}

/** Starts a long-running sandboxed node process (a service); returns the child. */
export function spawnSandboxedNode(layout, ports, nodeArgs, { cwd, env = {} } = {}) {
  const child = spawn("/usr/bin/sandbox-exec", [...nodeSandboxArgs(layout, ports), NODE_BIN, ...nodeArgs], {
    cwd: cwd ?? layout.release,
    env: serviceEnv(layout, env),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const output = [];
  child.stdout.on("data", (d) => output.push(d.toString()));
  child.stderr.on("data", (d) => output.push(d.toString()));
  child.output = () => output.join("");
  return child;
}

export function psql(layout, args, { input } = {}) {
  return spawnSync(`${PG_BINDIR}/psql`, ["-h", layout.pgsock, "-p", String(PG_PORT), "-X", "-q", "-v", "ON_ERROR_STOP=1", "-At", ...args], {
    encoding: "utf8",
    input,
  });
}

async function waitFor(predicate, what, timeoutMs = SOCKET_WAIT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(POLL_MS);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/**
 * The sandbox-exec arguments install-isolated.sh runs pg-init.sh with
 * (config.sh iso_set_pg_init_sandbox, profile nervix-demo-pginit.sb from the release).
 */
export function pgInitSandboxArgs(layout) {
  const result = spawnSync("bash", ["-c", 'source "$1"; shift; iso_set_pg_init_sandbox "$@"; printf "%s\\0" "${ISO_PG_INIT_SANDBOX[@]}"',
    "_", join(ISO_DIR, "config.sh"), layout.release, layout.state, dirname(PG_BIN)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`iso_set_pg_init_sandbox failed: ${result.stderr}`);
  return result.stdout.split("\0").slice(0, -1);
}

/** pg-init.sh from the layout's release, sandboxed as install-isolated.sh runs it. Returns spawnSync's result. */
export function runPgInit(layout, args = []) {
  return spawnSync("/usr/bin/sandbox-exec", [...pgInitSandboxArgs(layout), "/bin/bash", join(layout.release, "pg-init.sh"), ...args, layout.state, dirname(PG_BIN)], {
    cwd: "/", env: { PATH: "/usr/bin:/bin", HOME: join(layout.state, "runtime"), LC_ALL: "en_US.UTF-8" }, encoding: "utf8",
  });
}

/**
 * pg-init.sh (sandboxed, as the installer runs it) on the layout's state dir, then the cluster's postgres under
 * nervix-demo-pg.sb (as the plist runs it). Returns { stop() }.
 * `sandboxed: false` runs postgres unsandboxed and `trust: true` swaps the
 * peer-only pg_hba for "local all all trust": together they stand in for the
 * SHARED cluster (trust auth, COPY ... TO PROGRAM works), for the restore tests.
 */
export async function startCluster(layout, { sandboxed = true, trust = false } = {}) {
  const init = runPgInit(layout);
  if (init.status !== 0) throw new Error(`pg-init failed: ${init.stderr}`);
  if (trust) writeFileSync(join(layout.state, "pgdata", "pg_hba.conf"), "local all all trust\n", { mode: 0o600 });
  const pgArgs = [PG_BIN, "-D", join(layout.state, "pgdata")];
  const sandbox = ["-f", join(layout.current, "nervix-demo-pg.sb"), "-D", `STATE=${layout.state}`, "-D", `PG_BIN=${PG_BIN}`, "-D", `BREW=${BREW}`];
  const [command, args] = sandboxed ? ["/usr/bin/sandbox-exec", [...sandbox, ...pgArgs]] : [PG_BIN, pgArgs.slice(1)];
  const child = spawn(command, args, { cwd: layout.state, env: { LC_ALL: "en_US.UTF-8", LANG: "en_US.UTF-8" }, stdio: ["ignore", "pipe", "pipe"] });
  const output = [];
  child.stdout.on("data", (d) => output.push(d.toString()));
  child.stderr.on("data", (d) => output.push(d.toString()));
  await waitFor(() => existsSync(layout.socket) && psql(layout, ["-d", "postgres", "-c", "SELECT 1"]).status === 0, `postgres on ${layout.socket}`).catch((error) => {
    child.kill("SIGKILL");
    throw new Error(`${error.message}\n${output.join("")}`);
  });
  return Object.freeze({
    output: () => output.join(""),
    stop: () => stopChild(child, "SIGINT"),
  });
}

/** Stops a child and waits for it to exit (SIGKILL after 10 s). */
export function stopChild(child, signal = "SIGTERM") {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((done) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
    child.once("exit", () => {
      clearTimeout(timer);
      done();
    });
    child.kill(signal);
  });
}

export { waitFor };
