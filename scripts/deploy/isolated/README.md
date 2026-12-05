# Isolated public demo

The public demo (Tailscale Funnel on port 10000 to `127.0.0.1:28811`) used to
run as `davidai`, as two user LaunchAgents, on the shared Homebrew
`postgresql@16` cluster. That cluster trusts every local connection and
`davidai` is a superuser there, so a compromise of the demo meant a read of
`/Users/davidai` and `COPY ... TO PROGRAM` as `davidai`.

This directory moves the demo to:

- a hidden role account, `_nervixdemo` (uid/gid in 200-400, shell `/usr/bin/false`, home `/var/empty`);
- three LaunchDaemons, `com.nervix.world.demo-pg`, `demo-api` and `demo-web`, each run as
  `_nervixdemo` under `sandbox-exec` with a deny-by-default profile;
- a private Postgres cluster in `/usr/local/nervix-demo/state/pgdata`: no TCP, one unix socket in a
  mode-700 directory, peer auth;
- a pf anchor, `com.apple/nervix-world-demo`, that drops traffic to those two ports on every interface
  but `lo0` (kept loaded by the root job `com.nervix.world.demo-pf`);
- the same ports (28810 API, 28811 web), so the Funnel config does not change.

## What the sandbox allows

`nervix-demo.sb` (API and web, both node):

| Allowed | Denied |
| --- | --- |
| Read: the releases dir, `current`, `env/`, Homebrew `Cellar/` and `opt/` (node and its dylibs), `etc/ca-certificates`, system libraries and frameworks (`system.sb`) | Read or write anything under `/Users`, `/Volumes` or `/opt/homebrew/var` (the shared cluster's data), and `stat` or test for the existence of anything there |
| Read and write: `state/` only | Write anywhere else, including the release and `env/` |
| Bind and accept on the API and web ports (SBPL cannot limit that to loopback: the pf anchor drops those ports off `lo0`) | Bind any other port, TCP or UDP |
| Connect to `localhost:<API port>` and the socket dir `state/pgsock` | Any other outbound network: `/tmp/.s.PGSQL.5432`, `localhost:5432`, other loopback ports (8787, 18787, ...), port 443 or DNS anywhere, including this host's own tailnet and LAN addresses, where Tailscale serve proxies to loopback services |
| Exec of the exact node binary (the one `sandbox-exec` starts) | Exec of anything else, and fork (so no `/bin/sh` and no child processes) |

`nervix-demo-pg.sb` (Postgres): exec of the exact `postgres` binary, fork (backends), shared memory,
read of Homebrew `Cellar/` and `opt/`, read and write of `state/`, a unix socket in `state/pgsock`.
No network at all, and no `/Users` (no read, no `stat`). `COPY ... TO PROGRAM` fails (its `/bin/sh`
cannot run) and `pg_read_file` and `pg_stat_file` cannot reach `/Users`, even for the cluster's superuser.

`nervix-demo-pginit.sb` (`pg-init.sh`, run by the installer as `_nervixdemo`): `initdb` starts `postgres`
(bootstrap and single-user) on `state/pgdata`, whose `postgresql.conf` the demo can write, so a module it
names there (`shared_preload_libraries`) would run with whatever rights `initdb` has. The profile gives it
no network at all, no `/Users`, `/Volumes` or `/opt/homebrew/var`, writes only under `state/`, and exec of
only `/bin/bash`, `/bin/sh`, `mkdir`, `chmod`, `grep`, `id`, `locale` and the postgres `bin/` directory. On
an upgrade the installer runs it with `--no-initdb`: a missing `PG_VERSION` (the demo can delete it) stops
the install before anything is stopped instead of creating a new cluster. On a first install, leftover demo
daemons are booted out before `initdb`.

Resend and NervixPay are HTTPS APIs and are off in the public demo, so the node profile allows no
outbound 443 and no DNS. Enabling either needs an egress proxy on a unix socket in `state/` that
allowlists their hostnames and refuses 100.64.0.0/10, fd7a:115c:a1e0::/48, RFC 1918, link-local and
this host's own addresses: SBPL cannot filter by address range.

### pf

`nervix-demo.pf.conf` holds `block in quick on ! lo0 proto { tcp udp } from any to any port { 28810 28811 }`.
`pf-anchor.sh load` puts it in the anchor `com.apple/nervix-world-demo`, which macOS's own
`/etc/pf.conf` already evaluates (`anchor "com.apple/*"`), so the system `pf.conf` is not edited.
It enables pf if it is off (`pfctl -E`), then checks that pf is enabled, that the `com.apple/*` hook is in
the main ruleset and that the anchor holds exactly those rules. Funnel is not affected: tailscaled reaches
`127.0.0.1:28811` over `lo0`. The root job `com.nervix.world.demo-pf` runs `load` at boot and every 5
minutes from the root-owned release and logs to `/var/log/com.nervix.world.demo-pf.log`.
`install-isolated.sh` loads and checks the anchor before it stops anything, and checks it again before
it completes. Without the anchor the isolation goal is not met, so the install stops.

Homebrew keeps `etc/openssl@N/` readable by its owner only, and the sandbox denies it anyway, so the
services get `OPENSSL_CONF=<current>/openssl.cnf` (a minimal config) and
`SSL_CERT_FILE=/opt/homebrew/etc/ca-certificates/cert.pem` from the plist. Those two must be in the
process environment: node loads OpenSSL before it reads `--env-file`.

## Layout

```
/usr/local/nervix-demo/              root:wheel 755
  releases/<rev>/                    root:wheel, read-only for _nervixdemo
    app/dist/  server/{src,db,seed,node_modules,package.json}  shared/  scripts/deploy/serve.mjs
    nervix-demo.sb  nervix-demo-pg.sb  nervix-demo-pginit.sb  openssl.cnf  launcher.mjs  pg-init.sh
    nervix-demo.pf.conf  pf-anchor.sh  RELEASE
  current -> releases/<rev>
  state/                             _nervixdemo 700: pgdata/ pgsock/ logs/ runtime/
  env/                               root:_nervixdemo 750: api.env, web.env (640)
  backup/                            root 700: launchagents/ (what rollback restores), launchagents-<stamp>/,
                                     daemons-<stamp>/, upgrade-<stamp>/ (daemon plists and env files before an upgrade),
                                     env-<stamp>/ (the env files a failed first install left in env/)
/Library/LaunchDaemons/com.nervix.world.demo-{pg,api,web,pf}.plist
```

Root touches only directories whose parent is root-owned. It never follows a symlink (`chown -h`,
`chmod -h`) and refuses anything that is not a plain directory. `state/pgsock`, `state/logs` and
`state/runtime` are inside the demo-owned `state/`, so `layout.sh` creates and chmods them as
`_nervixdemo`: a symlink the demo plants there can only ever carry the demo's own privileges.

`api.env` and `web.env` are built by `env-file.mjs` from the old LaunchAgents' `EnvironmentVariables`
(every variable is copied, values never printed; the installer prints only the names), with the
database URL, HOME, USER and paths replaced. Today those agents set no secrets: the public demo
refuses to start with any payment, model or email key (`server/src/public-demo.mjs`).

## Files

| File | Runs as | Purpose |
| --- | --- | --- |
| `install-isolated.sh` | root (sudo) | The whole move and later upgrades, idempotent; see its header for the 9 steps and the recovery |
| `rollback-isolated.sh` | root (sudo) | Back to the LaunchAgents; `--restore-data` brings back the demo's data (not its schema); `--no-migrate` writes nothing to the shared cluster |
| `create-user.sh` | root | `_nervixdemo` via `sysadminctl -roleAccount`, dscl fallback; deletes `AuthenticationAuthority`; checks for no authority, `Password` `*`, hidden, and not in admin/staff/wheel/access_ssh/access_screensharing; never changes an existing account |
| `layout.sh` | root | The directory tree above (owners and modes) |
| `stage-release.sh` | root | Copies a built checkout into a release; refuses symlinks that leave it |
| `pg-init.sh` | `_nervixdemo`, under `nervix-demo-pginit.sb` | initdb once (never with `--no-initdb`), then (re)writes the managed settings and `pg_hba.conf` |
| `migrate-db.sh` | root (sudo -u each side) | Forward only (shared cluster to demo cluster): pg_dump (read-only session) and pg_restore, then per-table row counts. Refuses port 5432 as the destination |
| `restore-data.sh` | root (sudo -u each side) | Reverse (demo to shared), treating the demo as untrusted; see "Rollback" |
| `pf-anchor.sh`, `nervix-demo.pf.conf` | root | The pf anchor (load, check, unload) and its rules |
| `launcher.mjs` | inside the sandbox | Waits for the Postgres socket (API) or the API port (web), then imports the service in-process |
| `env-file.mjs`, `render-plists.mjs` | root | The env files and the three plists from `launchd/*.plist.template` |
| `config.sh` | | Names, paths and ports shared by install and rollback |
| `../lib.sh` | | Build, migrations and health check shared with `../install.sh` |

## Tests (no root needed)

```sh
# Everything except the end-to-end run (about a minute):
node --test scripts/deploy/isolated/

# End to end: the real server and serve.mjs from a staged release, under the
# sandbox, against a sandboxed temp cluster with migrations, seed and a signup.
# Needs a built checkout at a revision that has this directory, e.g.:
B=$(mktemp -d /private/tmp/nxbuild.XXXX)
git archive HEAD app server shared scripts | tar -x -C "$B"
bash -c 'source scripts/deploy/lib.sh; deploy_build "$1"' _ "$B"
NERVIX_ISO_BUILT_CHECKOUT="$B" node --test scripts/deploy/isolated/e2e.test.mjs
rm -rf "$B"
```

The tests build temp trees under `/private/tmp/nxiso-*` (a unix socket path must stay under 104
bytes), run Postgres clusters there as the current user on their own socket dirs, use free ports,
and remove everything afterwards. They never connect to the shared cluster or the running demo.

| Test file | Covers |
| --- | --- |
| `sandbox.test.mjs` | (a) no read of `~/.zshrc`, `/Users`, `/Users/Shared`, the checkout, outside files, `/opt/homebrew/var`, and no `stat`/`existsSync` there; (b) no connect to `/tmp/.s.PGSQL.5432`, `127.0.0.1:5432`, `::1:5432`, 8787, 18787, nor to port 443 on any of this host's own addresses or 1.1.1.1, nor DNS (TCP and UDP 53); (c) no `/bin/sh`, no shell, no child node; (d) reads the release (also via `current`) and `env/`, writes `state/`, binds the two ports, web reaches API, connects to its own socket; the sandboxed Postgres has no TCP, peer-only hba, and cannot `COPY TO PROGRAM` or read `/Users` |
| `e2e.test.mjs` | `GET /`, `/health`, `/api/health`, signup through the proxy, and the installers' full health check |
| `db.test.mjs` | pg-init idempotence and settings; pg-init as the installer runs it (sandboxed): a working cluster, and a module the demo injects into `postgresql.conf` during `initdb` (a racer appends `shared_preload_libraries`). A control shows that unsandboxed it lists `/Users` and connects to a unix socket and a TCP port outside `state/`; sandboxed it still loads but gets none of them. `--no-initdb` refuses a missing cluster; migrate-db copy, locale, row-count check, read-only source, refusal, forward only |
| `recovery.test.mjs` (`harness.mjs`) | The real `install-isolated.sh` and `rollback-isolated.sh` on a temp prefix, with shims for `launchctl`, `sudo`, `id -u`, `dscl`, `lsof`, `chown`, `install`, `pfctl` and `psql` (only paths, ports, user and retries in a copy of `config.sh` are rewritten). Upgrade failing at `wait_pg` or at the pf check: env files, demo-pg and demo-pf plists come back, demo-pg restarts on its old plist, api/web are never stopped. Upgrade without `PG_VERSION`: stops, no initdb, nothing stopped. First install failing at the pf check: demo-pg and demo-pf removed, anchor flushed, `current` removed, the env files moved to `backup/env-<stamp>/`, the agents untouched. First install failing inside the first `write_env` (`chown` shim fails): env files left by an earlier failed install go to `backup/env-<stamp>/`, the temp file is removed, `env/` is empty. First install failing at step 6 with the demo ports taken (`lsof` shim reports a pid): the agents' plists are back in `~/Library/LaunchAgents` and bootstrapped, the env files are in `backup/env-<stamp>/`, and the exit is non-zero with the "LaunchAgents restored" message. Leftover daemons booted out before initdb. Rollback: a failing shared migration still brings the agents back (warning); `--no-migrate` runs no `psql`; a re-run while the agents hold the ports (`lsof` reports a pid only while an agent is loaded) boots them out first, migrates, health-checks and completes; busy ports with a failed bootstrap say so in the error |
| `restore-data.test.mjs` | The reverse copy against an unsandboxed trust-auth stand-in for the shared cluster. A control shows that a plain `pg_dump \| pg_restore` runs the demo's `CHECK (f())` program as superuser. restore-data runs nothing, brings back only data into the trusted schema (sequences included), keeps the old copy, and leaves the restore role owning nothing. It rejects a full dump (FUNCTION/CONSTRAINT entries), a superuser restore role and a ledger mismatch |
| `pf.test.mjs` | The rules parse with the real `pfctl -n` and match the config ports; load/check/unload against a fake pfctl |
| `plists.test.mjs` | `plutil -lint`, UserName/GroupName, KeepAlive, sandbox-exec wrapper and its parameters, ports, env file, launcher waits, logs in `state/logs`, no `/Users` or 5432 |
| `launcher.test.mjs`, `env-file.test.mjs` | Argument parsing, waits and timeouts, argv rewrite through symlinks; env-file quoting and a node `--env-file` round trip |
| `root-scripts.test.mjs` | create-user (fake directory service: id choice, dscl fallback, ShadowHash authority removed, re-run changes nothing; an existing account with an authority, a password, not hidden, or in access_ssh/screensharing is refused and left untouched); layout modes and symlink refusal, also against a process swapping `state/logs` for a symlink across 150 runs; stage-release; the installer's exit handling under `/bin/bash` 3.2 (INT/HUP/TERM to the script and to its process group, a failure, `exit 0` before completion, completion); the installer's step order (recovery armed before the first change, `current` switched after migrations on an upgrade, pf checked before anything is stopped, completion after the listener check); root refusals; install.sh smoke; shellcheck; `/bin/bash` 3.2 parse |

## Root runbook

Run as `davidai` unless the line starts with `sudo`. Run steps 3 and 5 inside `tmux` or `screen`:
Ctrl-C, SIGTERM or a dropped SSH session make the installer recover (see "Recovery"), but it is
better that they do not happen halfway.

1. Merge `feat/demo-isolation` into main, then move the deploy checkout to it (it is detached at a
   later main than this branch's base, so do not check out the branch itself):
   ```sh
   D=/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy
   git -C "$D" fetch origin && git -C "$D" checkout --detach origin/main
   ls "$D/scripts/deploy/isolated/install-isolated.sh" "$D/scripts/deploy/isolated/restore-data.sh"
   ```
2. Run the tests from the deploy checkout (they need no root): `cd "$D" && node --test scripts/deploy/isolated/`
3. Install (about a minute of downtime while the data is copied):
   ```sh
   tmux new -s nervix-iso
   sudo "$D/scripts/deploy/isolated/install-isolated.sh" "$D"
   ```
   It builds `$D` as davidai, stages the release and smoke-tests it sandboxed as `_nervixdemo`,
   writes the env files, starts the demo cluster, loads and checks the pf anchor (and installs
   `com.nervix.world.demo-pf`), then backs up and removes the two LaunchAgents. After that it copies and
   verifies the database, starts the daemons, health-checks, checks that both ports are served by
   `_nervixdemo` and checks the anchor again. If pf cannot be enabled or the anchor does not hold, it
   stops before anything is stopped and the LaunchAgents keep serving.
4. Verify:
   ```sh
   sudo launchctl print system/com.nervix.world.demo-api | grep -E 'state =|pid ='
   lsof -nP -iTCP:28810 -iTCP:28811 -sTCP:LISTEN          # user column: _nervixdemo
   sudo pfctl -s info | head -1                           # Status: Enabled
   sudo pfctl -a com.apple/nervix-world-demo -s rules     # four "block drop in quick on ! lo0" rules
   sudo "$D/scripts/deploy/isolated/pf-anchor.sh" check
   curl -fsS http://127.0.0.1:28811/api/health
   curl -fsS "$(node "$D/scripts/deploy/public-origin.mjs" 10000)/api/health"
   sudo tail -n 20 /usr/local/nervix-demo/state/logs/api.err.log
   ```
   From another machine on the LAN or tailnet, `curl -m 5 http://<this Mac's LAN or 100.x IP>:28811/`
   must time out (pf drops it), while the Funnel URL above keeps working.
5. Later deploys (upgrades): update `$D`, then the same `sudo ... install-isolated.sh "$D"`.
   Migrations and the seed run on the demo cluster from the new release; the data copy happens only on
   the first run, and `current` moves to the new release only after they succeed. Re-run it also after
   `brew upgrade node` or `postgresql@16`: the plists name the resolved Cellar binaries.

### Recovery

The installer decides with a completion flag, set once the listeners and the anchor have been checked,
not with the exit status. Any failure or signal before that recovers:

- before the old services are stopped (steps 1 to 5): `current` goes back to the previous release.
  Upgrade: the env files and the demo-pg and demo-pf plists saved in `backup/upgrade-<stamp>/` are put
  back; a daemon whose plist this run replaced is booted out and started again on the saved one, and the
  installer waits for demo-pg. The API and web daemons were never stopped. First install: the demo-pg and
  demo-pf daemons are booted out and their plists removed, the pf anchor is flushed, `current` is
  removed, `api.env` and `web.env` (this run's, or an earlier failed install's) move to
  `backup/env-<stamp>/` and a half-written `.<name>.env.<pid>` is removed, so no root job and no
  `env/` file is left behind; the LaunchAgents kept serving. pf itself stays enabled if
  `pf-anchor.sh load` turned it on (`pfctl -E`), which with the stock `/etc/pf.conf` blocks nothing else;
- first install, from step 6: the env files move to `backup/env-<stamp>/` the same way, then
  `rollback-isolated.sh --no-migrate` (the LaunchAgents come back; nothing is written to the shared
  cluster, since the checkout's migrations may be what failed). The agents come back even when the
  demo ports are still taken (the usual step 6 failure): the rollback restores and bootstraps them
  first, then fails naming the pid that holds the port; stop it and re-run the rollback (it boots
  the owner's own agents out before its port check, so their KeepAlive restart does not block it);
- upgrade, from step 6: the previous ISOLATED release comes back. Its daemon plists and env files
  (saved to `backup/upgrade-<stamp>/`) are restored, `current` points at it again, and the daemons
  are restarted and health-checked. It never falls back to the unsandboxed LaunchAgents. Migrations
  the failed release applied stay applied, so keep migrations additive.

If the recovery itself reports a failure, the saved files are in `/usr/local/nervix-demo/backup/`; the
installer's last lines name them.

### Rollback

```sh
sudo "$D/scripts/deploy/isolated/rollback-isolated.sh"                  # agents back, shared DB as of the migration
sudo "$D/scripts/deploy/isolated/rollback-isolated.sh" --restore-data   # also bring the demo's data back first
```

Both boot out the four daemons, flush the pf anchor (pf stays enabled; nothing else uses the anchor)
and move the daemon plists to `backup/daemons-<stamp>/`. They bootstrap the LaunchAgents first, then
apply the deploy checkout's pending migrations to the SHARED `nervix_world_demo` as `davidai` (the agents
run that checkout's code, as `install.sh` would): unlike the install, a plain rollback writes to the shared
cluster. A failing migration is a warning and never keeps the agents down; fix it and re-run the rollback.
A port still taken by another process once the daemons are out does not keep them down either: the
agents are restored and bootstrapped, then the rollback exits non-zero ("LaunchAgents restored and
bootstrapped, but the demo ports were still taken", the pid on the line before; "restored (bootstrap
failed; they start at the next login)" when `launchctl bootstrap` failed), with no migration and no
health check; stop that process and re-run it. A re-run boots the owner's agents out before it checks
the ports (they are KeepAlive and hold the ports by then), so only another process counts as busy and
a re-run, also after a successful rollback, completes.
`--no-migrate` skips that (the installer's own recovery passes it).

Data written after the migration (signups, sessions, chat) lives only in the demo cluster. A plain
rollback leaves it in `/usr/local/nervix-demo/state/pgdata`, and the agents see the shared database as
it was at migration time.

`--restore-data` treats the demo database as untrusted: the demo API is superuser of its own cluster,
so it can put functions, constraints or triggers in it that would run as `davidai` (superuser, trust
auth) if a dump of it were restored as before. `restore-data.sh` therefore:

1. creates (once) the LOGIN-only role `nervix_demo_restore` in the shared cluster, and refuses to go on
   if that role has anything more (superuser, createdb, createrole, replication, bypassrls, memberships);
2. builds a staging database `nervix_world_demo_restore_<stamp>` from the current release's own
   migrations (root-owned) and requires the demo's migration ledger to list exactly those;
3. dumps only `--data-only` of that schema's tables from the demo, and rejects the dump if
   `pg_restore -l` lists anything but TABLE DATA or SEQUENCE SET of those names;
4. loads it as `nervix_demo_restore`, which has INSERT (and sequence UPDATE) on those tables for the
   load only, then checks that the staging schema is unchanged and that every row count matches the
   demo's;
5. renames the shared `nervix_world_demo` to `nervix_world_demo_before_<stamp>` (kept: drop it by hand
   once the rollback is confirmed) and the staging database to `nervix_world_demo`, owned by `davidai`.

The role is the only object it adds to the shared cluster. It changes no setting and restarts nothing.
Neither rollback drops a database, deletes the account or removes `/usr/local/nervix-demo`.

## Open items

- **Not run as root here.** `create-user.sh`, `layout.sh`, `install-isolated.sh`,
  `rollback-isolated.sh` and `pf-anchor.sh` are tested through their seams, fakes and guards only.
  `recovery.test.mjs` runs the real installer up to step 6 and the real rollback against shims; of
  the recovery from step 6 on, `rollback_first_install` is run for real only for the busy-port
  failure, and `rollback_upgrade` is covered by static ordering tests only. The first real run is the runbook above.
- **pf not exercised for real.** The rules are parsed by the real `pfctl -n`, but loading the anchor,
  enabling pf and the LAN/tailnet refusal need root and another machine (step 4). If something else
  on this Mac reloads pf with a ruleset that lacks `anchor "com.apple/*"`, the demo-pf job's next
  `check` fails and logs it; the ports are then open off `lo0` again until that is fixed.
- **launchd log files in `state/logs`.** The three demo plists set `StandardOutPath` and
  `StandardErrorPath` inside the demo-owned `state/logs`. If launchd opens those files as root before
  it drops to `_nervixdemo` (not verified), a symlink planted there could make it create or append to a
  file of the demo's choosing as root. Moving the logs to a root-owned directory with files pre-created
  for `_nervixdemo` closes that either way; not done here.
- **Homebrew symlink permissions.** Many `/opt/homebrew/opt/*` links are mode `lrwx------`. macOS
  does not check symlink modes on lookup, and the installer's smoke step (node under the sandbox as
  `_nervixdemo`) fails loudly before anything is stopped if that is wrong. Not testable without root.
- Logs in `state/logs` are not rotated.
