/**
 * A no-root harness for install-isolated.sh and rollback-isolated.sh (not a
 * test file itself). It copies scripts/deploy/{lib.sh,isolated/} into a temp
 * tree and rewrites ONLY the path, port, user and retry values in the copy's
 * config.sh (every rewrite must match, so a renamed setting fails loudly).
 * The root-only tools are shims on PATH that record their calls:
 *   launchctl  print/bootout/bootstrap against a state dir (never the real launchd)
 *              (bootstrap fails while ctl/bootstrap_fail exists, as when the owner is not logged in)
 *   sudo       drops "-u <user> -H --" and runs the command as the test user
 *   id -u      prints 0 (the scripts' root check); everything else is the real id
 *   dscl, install   a fixed home, plain copy
 *   lsof       no listeners, unless ctl/lsof_listener exists: then it prints that
 *              file (a pid) for every query, as if another process held the port;
 *              ctl/lsof_agent_pid is printed only while a demo LaunchAgent is
 *              loaded (KeepAlive agents holding the ports themselves)
 *   chown      no-op; fails on an env temp file while ctl/chown_fail_env exists
 *   pfctl      (via PFCTL) the anchor in the state dir; "-s info" reports Enabled
 *              for the first <ctl/pf_info_limit> calls only
 *   pgbin/     the real initdb and postgres; pg_isready answers ctl/pg_ready;
 *              psql is fake and logs (no cluster is ever contacted)
 * create-user.sh and layout.sh are replaced by stubs (they have their own tests).
 * Nothing here touches launchd, pf, the shared cluster or ports 28810/28811.
 */

import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { DEPLOY_DIR, freePort, ISO_DIR, PG_BINDIR, RUNTIME_FILES } from "./helpers.mjs";

export const LABELS = Object.freeze({
  pg: "com.nervix.world.demo-pg", api: "com.nervix.world.demo-api", web: "com.nervix.world.demo-web", pf: "com.nervix.world.demo-pf",
});
const ME = userInfo().username;
const MY_GROUP = spawnSync("id", ["-gn"], { encoding: "utf8" }).stdout.trim();
const MY_UID = String(userInfo().uid);

const exe = (path, text) => {
  writeFileSync(path, text);
  chmodSync(path, 0o755);
};

export const plistText = (label, extra = "") => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>${label}</string>${extra}</dict></plist>
`;

function writeShims(h) {
  const bin = join(h, "bin");
  mkdirSync(bin);
  exe(join(bin, "launchctl"), `#!/bin/bash
printf '%s\\n' "$*" >> "${h}/launchctl.log"
key() { printf '%s' "\${1//\\//_}"; }
case "$1" in
  print) [[ -e "${h}/launchd/$(key "$2")" ]] ;;
  bootout) [[ -e "${h}/launchd/$(key "$2")" ]] || exit 3; rm -f "${h}/launchd/$(key "$2")" ;;
  bootstrap) [[ ! -e "${h}/ctl/bootstrap_fail" ]] || exit 5; name="$(key "$2")_$(basename "$3" .plist)"; cp "$3" "${h}/launchd/$name"; cat "$3" >> "${h}/bootstrapped.log" ;;
  *) echo "fake launchctl: unexpected $*" >&2; exit 2 ;;
esac
`);
  exe(join(bin, "sudo"), `#!/bin/bash
while [[ $# -gt 0 ]]; do case "$1" in -u) shift 2 ;; -H) shift ;; --) shift; break ;; *) break ;; esac; done
exec "$@"
`);
  exe(join(bin, "id"), `#!/bin/bash
if [[ "$*" == "-u" ]]; then echo 0; else exec /usr/bin/id "$@"; fi
`);
  exe(join(bin, "dscl"), `#!/bin/bash
echo "NFSHomeDirectory: ${h}/home"
`);
  exe(join(bin, "lsof"), `#!/bin/bash
if [[ -e "${h}/ctl/lsof_listener" ]]; then cat "${h}/ctl/lsof_listener"; fi
if [[ -e "${h}/ctl/lsof_agent_pid" ]] && compgen -G "${h}/launchd/gui_*_com.nervix.world.demo-*" >/dev/null; then cat "${h}/ctl/lsof_agent_pid"; fi
exit 0
`);
  exe(join(bin, "chown"), `#!/bin/bash
if [[ -e "${h}/ctl/chown_fail_env" && "$*" == *.env.* ]]; then exit 1; fi
exit 0
`);
  exe(join(bin, "install"), `#!/bin/bash
mode=644
while getopts o:g:m: opt; do case "$opt" in m) mode="$OPTARG" ;; *) ;; esac; done
shift $((OPTIND - 1))
cp "$1" "$2" && chmod "$mode" "$2"
`);
  exe(join(bin, "pfctl"), `#!/bin/bash
ctl="${h}/ctl"
case "$*" in
  "-a com.apple/nervix-world-demo -f "*) /sbin/pfctl -nvf "$4" 2>/dev/null > "$ctl/anchor" ;;
  "-a com.apple/nervix-world-demo -n -v -f "*) /sbin/pfctl -nvf "$6" 2>/dev/null ;;
  "-a com.apple/nervix-world-demo -s rules") cat "$ctl/anchor" 2>/dev/null ;;
  "-a com.apple/nervix-world-demo -F rules") rm -f "$ctl/anchor"; touch "$ctl/anchor-flushed" ;;
  "-E") ;;
  "-s info") n=$(( $(cat "$ctl/pf_info_count" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$ctl/pf_info_count"
    if (( n <= $(cat "$ctl/pf_info_limit" 2>/dev/null || echo 999) )); then echo "Status: Enabled"; else echo "Status: Disabled"; fi ;;
  "-s rules") echo 'anchor "com.apple/*" all' ;;
  *) echo "fake pfctl: unexpected $*" >&2; exit 2 ;;
esac
`);
  const pgbin = join(h, "pgbin");
  mkdirSync(pgbin);
  for (const tool of ["initdb", "postgres"]) symlinkSync(realpathSync(join(PG_BINDIR, tool)), join(pgbin, tool));
  exe(join(pgbin, "pg_isready"), `#!/bin/bash\n[[ -e "${h}/ctl/pg_ready" ]]\n`);
  // Fake psql: a ledger-less-but-migrated demo database; a migration containing FAIL fails.
  exe(join(pgbin, "psql"), `#!/bin/bash
printf '%s\\n' "$*" >> "${h}/psql.log"
case "$*" in
  *"-f -"*) grep -q FAIL && exit 3; exit 0 ;;
  *"to_regclass("*) echo t ;;
esac
exit 0
`);
}

function rewriteConfig(h, ports) {
  const path = join(h, "scripts/deploy/isolated/config.sh");
  const values = {
    ISO_PREFIX: join(h, "prefix"), ISO_DEMO_USER: ME, ISO_DEMO_GROUP: MY_GROUP, ISO_PG_BINDIR: join(h, "pgbin"),
    ISO_SHARED_PG_HOST: join(h, "no-shared-cluster"), ISO_API_PORT: ports.api, ISO_WEB_PORT: ports.web,
    ISO_DAEMON_DIR: join(h, "daemons"), ISO_HEALTH_TRIES: 2, ISO_PORT_WAIT_TRIES: 1, ISO_PG_WAIT_TRIES: 1,
    ISO_SAFE_PATH: `${join(h, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`,
  };
  let text = readFileSync(path, "utf8");
  for (const [name, value] of Object.entries(values)) {
    const re = new RegExp(`^readonly ${name}=.*$`, "m");
    if (!re.test(text)) throw new Error(`harness: config.sh has no readonly ${name}`);
    text = text.replace(re, `readonly ${name}=${value}`);
  }
  writeFileSync(path, text);
}

function makeCheckout(h, migrations) {
  const co = join(h, "checkout");
  const files = {
    "app/dist/index.html": '<div id="root"></div>', "server/package.json": "{}", "server/src/index.mjs": "",
    "server/node_modules/pg/package.json": "{}", "server/seed/public-demo.mjs": "", "shared/contracts/c.json": "{}",
    "scripts/deploy/serve.mjs": "", ...Object.fromEntries(Object.entries(migrations).map(([n, sql]) => [`server/db/migrations/${n}`, sql])),
    ...Object.fromEntries(RUNTIME_FILES.map((f) => [`scripts/deploy/isolated/${f}`, readFileSync(join(ISO_DIR, f), "utf8")])),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(co, path, ".."), { recursive: true });
    writeFileSync(join(co, path), text);
  }
  const git = (...args) => spawnSync("git", ["-C", co, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "fixture");
  return co;
}

/**
 * A fresh harness. `upgrade: true` pre-installs an isolated demo (release "old",
 * its four daemons loaded, env files, a cluster marker unless `pgVersion: false`);
 * otherwise a first install with the two LaunchAgents in place.
 */
export async function makeHarness({ upgrade = false, pgVersion = true, migrations = { "001_init.sql": "SELECT 1;" } } = {}) {
  const h = realpathSync(mkdtempSync("/private/tmp/nxiso-h-"));
  const ports = { api: await freePort(), web: await freePort() };
  mkdirSync(join(h, "scripts/deploy"), { recursive: true });
  cpSync(ISO_DIR, join(h, "scripts/deploy/isolated"), { recursive: true });
  cpSync(join(DEPLOY_DIR, "lib.sh"), join(h, "scripts/deploy/lib.sh"));
  exe(join(h, "scripts/deploy/isolated/create-user.sh"), "#!/usr/bin/env bash\nexit 0\n");
  const prefix = join(h, "prefix");
  exe(join(h, "scripts/deploy/isolated/layout.sh"), `#!/usr/bin/env bash\nmkdir -p "${prefix}"/{releases,backup,env,state/pgsock,state/logs,state/runtime}\nchmod 700 "${prefix}/state"\n`);
  rewriteConfig(h, ports);
  writeShims(h);
  for (const d of ["launchd", "ctl", "daemons", "home/Library/LaunchAgents"]) mkdirSync(join(h, d), { recursive: true });
  const checkout = makeCheckout(h, migrations);
  const agentExtra = `<key>WorkingDirectory</key><string>${checkout}/server</string><key>EnvironmentVariables</key><dict><key>FROM_AGENT</key><string>1</string></dict>`;
  for (const label of [LABELS.api, LABELS.web]) writeFileSync(join(h, "home/Library/LaunchAgents", `${label}.plist`), plistText(label, agentExtra));
  for (const label of [LABELS.api, LABELS.web]) writeFileSync(join(h, "launchd", `gui_${MY_UID}_${label}`), "");
  if (upgrade) {
    for (const d of ["releases/old", "backup/launchagents", "env", "state/pgsock", "state/logs", "state/runtime"]) mkdirSync(join(prefix, d), { recursive: true });
    for (const f of RUNTIME_FILES) cpSync(join(ISO_DIR, f), join(prefix, "releases/old", f));
    symlinkSync("releases/old", join(prefix, "current"));
    for (const label of Object.values(LABELS)) {
      writeFileSync(join(h, "daemons", `${label}.plist`), plistText(label, "<key>Old</key><true/>"));
      writeFileSync(join(h, "launchd", `system_${label}`), "");
    }
    for (const name of ["api", "web"]) writeFileSync(join(prefix, "env", `${name}.env`), `OLD_${name.toUpperCase()}='1'\n`);
    if (pgVersion) {
      mkdirSync(join(prefix, "state/pgdata"), { recursive: true, mode: 0o700 });
      writeFileSync(join(prefix, "state/pgdata/PG_VERSION"), "16\n");
      writeFileSync(join(prefix, "state/pgdata/postgresql.conf"), "");
    }
  }
  const file = (rel) => join(h, rel);
  const read = (rel) => (existsSync(file(rel)) ? readFileSync(file(rel), "utf8") : null);
  return Object.freeze({
    h, ports, prefix, checkout, uid: MY_UID,
    file, read, exists: (rel) => existsSync(file(rel)),
    lines: (rel) => (read(rel) ?? "").split("\n").filter(Boolean),
    set: (name, value = "") => writeFileSync(join(h, "ctl", name), String(value)),
    loaded: (domainLabel) => existsSync(join(h, "launchd", domainLabel.replace(/\//g, "_"))),
    /** Runs scripts/deploy/isolated/<script> as "root" (the shims); async, so a fake server in this process can answer. */
    run: (script, args = []) => new Promise((done) => {
      const child = spawn("/bin/bash", [join(h, "scripts/deploy/isolated", script), ...args], {
        cwd: h, env: { PATH: `${join(h, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: join(h, "home"), SUDO_USER: ME, PFCTL: join(h, "bin/pfctl"), LC_ALL: "en_US.UTF-8" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => { stdout += d; });
      child.stderr.on("data", (d) => { stderr += d; });
      child.once("exit", (status) => done({ status, stdout, stderr }));
    }),
    remove: () => rmSync(h, { recursive: true, force: true }),
  });
}
