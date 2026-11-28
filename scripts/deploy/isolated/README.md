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
- the same ports (28810 API, 28811 web), so the Funnel config does not change.

## What the sandbox allows

`nervix-demo.sb` (API and web, both node):

| Allowed | Denied |
| --- | --- |
| Read: the releases dir, `current`, `env/`, Homebrew `Cellar/` and `opt/` (node and its dylibs), `etc/ca-certificates`, system libraries and frameworks (`system.sb`) | Read or write anything under `/Users`, `/Volumes` or `/opt/homebrew/var` (the shared cluster's data) |
| Read and write: `state/` only | Write anywhere else, including the release and `env/` |
| Bind and accept on the API and web ports | Bind any other port, TCP or UDP |
| Connect to `localhost:<API port>`, the socket dir `state/pgsock`, outbound TCP 443 and DNS (Resend and NervixPay are HTTPS APIs; both are off in the public demo today) | Connect to `/tmp/.s.PGSQL.5432` or `localhost:5432`, or any other loopback port (8787, 18787, ...) |
| Exec of the exact node binary (the one `sandbox-exec` starts) | Exec of anything else, and fork (so no `/bin/sh` and no child processes) |

`nervix-demo-pg.sb` (Postgres): exec of the exact `postgres` binary, fork (backends), shared memory,
read of Homebrew `Cellar/` and `opt/`, read and write of `state/`, a unix socket in `state/pgsock`.
No network at all, and no `/Users`. `COPY ... TO PROGRAM` fails (its `/bin/sh` cannot run) and
`pg_read_file` cannot reach `/Users`, even for the cluster's superuser.

Homebrew keeps `etc/openssl@N/` readable by its owner only, and the sandbox denies it anyway, so the
services get `OPENSSL_CONF=<current>/openssl.cnf` (a minimal config) and
`SSL_CERT_FILE=/opt/homebrew/etc/ca-certificates/cert.pem` from the plist. Those two must be in the
process environment: node loads OpenSSL before it reads `--env-file`.

## Layout

```
/usr/local/nervix-demo/              root:wheel 755
  releases/<rev>/                    root:wheel, read-only for _nervixdemo
    app/dist/  server/{src,db,seed,node_modules,package.json}  shared/  scripts/deploy/serve.mjs
    nervix-demo.sb  nervix-demo-pg.sb  openssl.cnf  launcher.mjs  pg-init.sh  RELEASE
  current -> releases/<rev>
  state/                             _nervixdemo 700: pgdata/ pgsock/ logs/ runtime/
  env/                               root:_nervixdemo 750: api.env, web.env (640)
  backup/                            root 700: launchagents/ (what rollback restores), launchagents-<stamp>/, daemons-<stamp>/
/Library/LaunchDaemons/com.nervix.world.demo-{pg,api,web}.plist
```

`api.env` and `web.env` are built by `env-file.mjs` from the old LaunchAgents' `EnvironmentVariables`
(every variable is copied, values never printed; the installer prints only the names), with the
database URL, HOME, USER and paths replaced. Today those agents set no secrets: the public demo
refuses to start with any payment, model or email key (`server/src/public-demo.mjs`).

## Files

| File | Runs as | Purpose |
| --- | --- | --- |
| `install-isolated.sh` | root (sudo) | The whole move, idempotent; see its header for the 9 steps |
| `rollback-isolated.sh` | root (sudo) | Back to the LaunchAgents; `--restore-data` copies the data back |
| `create-user.sh` | root | `_nervixdemo` via `sysadminctl -roleAccount`, dscl fallback; checks and never changes an existing account |
| `layout.sh` | root | The directory tree above (owners and modes) |
| `stage-release.sh` | root | Copies a built checkout into a release; refuses symlinks that leave it |
| `pg-init.sh` | `_nervixdemo` | initdb once, then (re)writes the managed settings and `pg_hba.conf` |
| `migrate-db.sh` | root (sudo -u each side) | pg_dump (read-only session) and pg_restore, then per-table row counts |
| `launcher.mjs` | inside the sandbox | Waits for the Postgres socket (API) or the API port (web), then imports the service in-process |
| `env-file.mjs`, `render-plists.mjs` | root | The env files and the three plists from `launchd/*.plist.template` |
| `config.sh` | | Names, paths and ports shared by install and rollback |
| `../lib.sh` | | Build, migrations and health check shared with `../install.sh` |

## Tests (no root needed)

```sh
# Everything except the end-to-end run (about 20 s):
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
| `sandbox.test.mjs` | (a) no read of `~/.zshrc`, `/Users`, `/Users/Shared`, the checkout, outside files, `/opt/homebrew/var`; (b) no connect to `/tmp/.s.PGSQL.5432`, `127.0.0.1:5432`, `::1:5432`, 8787, 18787; (c) no `/bin/sh`, no shell, no child node; (d) reads the release (also via `current`) and `env/`, writes `state/`, binds the two ports, web reaches API, connects to its own socket; the sandboxed Postgres has no TCP, peer-only hba, and cannot `COPY TO PROGRAM` or read `/Users` |
| `e2e.test.mjs` | `GET /`, `/health`, `/api/health`, signup through the proxy, and the installers' full health check |
| `db.test.mjs` | pg-init idempotence and settings; migrate-db copy, locale, row-count check, read-only source, refusal, `--replace` |
| `plists.test.mjs` | `plutil -lint`, UserName/GroupName, KeepAlive, sandbox-exec wrapper and its parameters, ports, env file, launcher waits, logs in `state/logs`, no `/Users` or 5432 |
| `launcher.test.mjs`, `env-file.test.mjs` | Argument parsing, waits and timeouts, argv rewrite through symlinks; env-file quoting and a node `--env-file` round trip |
| `root-scripts.test.mjs` | create-user (fake directory service: id choice, dscl fallback, re-run changes nothing, existing account untouched), layout modes, stage-release, root refusals, install.sh smoke, shellcheck, `/bin/bash` 3.2 parse |

## Root runbook

Run as `davidai` unless the line starts with `sudo`.

1. Merge `feat/demo-isolation` into main, then move the deploy checkout to it (it is detached at a
   later main than this branch's base, so do not check out the branch itself):
   ```sh
   D=/Users/davidai/Sandbox/deepseek-harness-workspace/nervix-world-demo-deploy
   git -C "$D" fetch origin && git -C "$D" checkout --detach origin/main
   ls "$D/scripts/deploy/isolated/install-isolated.sh"
   ```
2. Run the tests from the deploy checkout (they need no root): `cd "$D" && node --test scripts/deploy/isolated/`
3. Install (about a minute of downtime while the data is copied):
   ```sh
   sudo "$D/scripts/deploy/isolated/install-isolated.sh" "$D"
   ```
   It builds `$D` as davidai, stages the release, writes the env files, starts the demo cluster,
   backs up and removes the two LaunchAgents, copies and verifies the database, starts the daemons,
   health-checks and checks that both ports are served by `_nervixdemo`. On any failure after the
   agents are stopped it runs the rollback itself.
4. Verify:
   ```sh
   sudo launchctl print system/com.nervix.world.demo-api | grep -E 'state =|pid ='
   lsof -nP -iTCP:28810 -iTCP:28811 -sTCP:LISTEN          # user column: _nervixdemo
   curl -fsS http://127.0.0.1:28811/api/health
   curl -fsS https://dans-mac-studio.tailc56ca0.ts.net:10000/api/health
   sudo tail -n 20 /usr/local/nervix-demo/state/logs/api.err.log
   ```
5. Later deploys: update `$D`, then the same `sudo ... install-isolated.sh "$D"` (migrations and seed
   run on the demo cluster; the data copy happens only on the first run). Re-run it also after
   `brew upgrade node` or `postgresql@16`: the plists name the resolved Cellar binaries.

Rollback:

```sh
sudo "$D/scripts/deploy/isolated/rollback-isolated.sh"                  # agents back, shared DB as of the migration
sudo "$D/scripts/deploy/isolated/rollback-isolated.sh" --restore-data   # also copy the demo data back first
```

Data written after the migration (signups, sessions, chat) lives only in the demo cluster. A plain
rollback leaves it in `/usr/local/nervix-demo/state/pgdata` and the agents see the shared database as
it was at migration time. `--restore-data` copies the demo database back with the same row-count
check; the shared copy it replaces is kept as `nervix_world_demo_before_<stamp>` (drop it by hand
once the rollback is confirmed). Neither path drops a database, deletes the account or removes
`/usr/local/nervix-demo`.

## Open items

- **Wildcard bind on the two demo ports.** SBPL's `localhost:<port>` filter also matches
  `0.0.0.0:<port>`, and inbound peer filters are not applied on accept (tested on macOS 27.2). A
  compromised API or web process could re-listen on all interfaces on 28810 or 28811 (only those).
  The services themselves bind `127.0.0.1`. Closing it needs a pf rule, which changes system firewall
  state and is left to David, for example an anchor with
  `block in quick on ! lo0 proto tcp to any port { 28810 28811 }` (Funnel reaches the web server over lo0).
- **Outbound 443 and DNS to any host** stay open for Resend and NervixPay, so a compromised process
  can still exfiltrate what it can read (its own release, env and state). Tighten to a proxy or
  remove the rules if the public demo never enables those providers.
- **Homebrew symlink permissions.** Many `/opt/homebrew/opt/*` links are mode `lrwx------`. macOS
  does not check symlink modes on lookup, and the installer's smoke step (node under the sandbox as
  `_nervixdemo`) fails loudly before anything is stopped if that is wrong. Not testable without root.
- **Not run as root here.** `create-user.sh`, `layout.sh`, `install-isolated.sh` and
  `rollback-isolated.sh` are tested through their seams and guards only; the first real run is the
  runbook above.
- Logs in `state/logs` are not rotated.
