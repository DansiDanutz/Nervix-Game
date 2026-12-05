#!/usr/bin/env bash
# Nervix World public demo, isolated: move the demo from davidai's
# LaunchAgents to sandboxed LaunchDaemons running as _nervixdemo, with its own
# Postgres cluster. Root, idempotent (a re-run deploys the checkout's current build).
#
#   sudo scripts/deploy/isolated/install-isolated.sh <deploy-checkout> [--skip-build]
#
# 1. create-user.sh and layout.sh (account _nervixdemo, /usr/local/nervix-demo).
# 2. Builds <deploy-checkout> as the invoking user (SUDO_USER), with the same
#    steps as install.sh (lib.sh deploy_build); --skip-build uses it as built.
# 3. Copies the build into releases/<rev>/ (root-owned, read-only) and runs
#    it sandboxed as _nervixdemo once (smoke). First install: current points
#    at it now. Upgrade (the daemons are already installed): current keeps
#    pointing at the running release until step 8 has succeeded.
# 4. Writes env/api.env and env/web.env from the old LaunchAgents' environment
#    (values are copied, never printed), pointing the API at the demo cluster.
# 5. Initialises the demo cluster (pg-init.sh as _nervixdemo, under
#    nervix-demo-pginit.sb: initdb starts postgres on a postgresql.conf the
#    demo can write) and starts com.nervix.world.demo-pg. First install: any
#    leftover demo daemons are booted out before that. Upgrade: a missing
#    cluster is an error (never a new initdb). Loads the pf anchor
#    (pf-anchor.sh: the demo ports only on lo0, since the sandbox cannot stop
#    a 0.0.0.0 bind) and installs com.nervix.world.demo-pf, which re-asserts
#    it at boot and every 5 minutes. Without that anchor the isolation goal is not met, so the
#    install stops here, before anything is stopped, if it is not in place.
# 6. Backs up the old LaunchAgent plists to backup/launchagents/, boots them out
#    of gui/<uid> and removes them from ~/Library/LaunchAgents (so a login
#    cannot start them again next to the daemons).
# 7. First run only: migrate-db.sh copies nervix_world_demo from the shared
#    cluster (read-only) and verifies every table's row count.
# 8. Applies pending migrations and the public demo seed (sandboxed) to the
#    demo cluster, from the new release; on an upgrade, current moves to it now.
# 9. Starts com.nervix.world.demo-api and demo-web, health-checks the same
#    ports (28810/28811: Tailscale Funnel needs no change), checks that both
#    listeners belong to _nervixdemo, and prints a summary.
#
# Failure, Ctrl-C, SIGTERM or a dropped terminal (SIGHUP) before the end of
# step 9 always recovers (a completion flag, not $?, decides):
#   - before step 6: current goes back to the previous release; the running
#     services were not stopped. Upgrade: the env files and the demo-pg and
#     demo-pf daemons as they were (from backup/upgrade-<stamp>/), demo-pg
#     restarted on its old plist if this run replaced it. First install: the
#     demo-pg and demo-pf daemons this run installed are removed again, the
#     pf anchor is flushed, current is removed, env/api.env and web.env
#     (also an earlier failed install's) move to backup/env-<stamp>/ and
#     write_env's temp files are removed;
#   - first install, from step 6: the env files move to backup/env-<stamp>/
#     the same way, then rollback-isolated.sh --no-migrate (back to
#     the LaunchAgents, nothing written to the shared cluster; they are
#     restored even when the demo ports are still taken, and it fails after);
#   - upgrade, from step 6: back to the previous ISOLATED release (current,
#     env files and daemon plists as they were, daemons restarted and
#     health-checked). It never falls back to the unsandboxed LaunchAgents.
# Run it inside tmux/screen anyway: a dropped session triggers that recovery.
#
# Never touches: the shared cluster's config or service (only pg_dump/SELECT on
# first run; its recovery runs rollback-isolated.sh with --no-migrate), Tailscale
# Funnel, ports other than 28810/28811.
set -euo pipefail

export ISO_SCRIPT=install-isolated
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
readonly SCRIPT_DIR
# shellcheck source=scripts/deploy/isolated/config.sh
source "$SCRIPT_DIR/config.sh"
deploy_log() { iso_log "$@"; }
deploy_fail() { iso_die "$@"; }
# shellcheck source=scripts/deploy/lib.sh
source "$SCRIPT_DIR/../lib.sh"

readonly MIN_FREE_KB=$((2 * 1024 * 1024))
readonly MIN_NODE_MAJOR=20

usage() { iso_die "usage: install-isolated.sh <deploy-checkout> [--skip-build]"; }
CHECKOUT_ARG=""
SKIP_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    -*) usage ;;
    *) [[ -z "$CHECKOUT_ARG" ]] || usage; CHECKOUT_ARG="$arg" ;;
  esac
done
[[ -n "$CHECKOUT_ARG" ]] || usage
[[ "$(id -u)" -eq 0 ]] || iso_die "run as root: sudo $0 $*"
OWNER="${SUDO_USER:-}"
[[ -n "$OWNER" && "$OWNER" != root ]] || iso_die "run through sudo from the account that owns the checkout (SUDO_USER is unset)"
OWNER_UID="$(id -u "$OWNER")"
OWNER_HOME="$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{print $2}')"
readonly OWNER OWNER_UID OWNER_HOME
readonly OWNER_DOMAIN="gui/$OWNER_UID"
readonly AGENTS_DIR="$OWNER_HOME/Library/LaunchAgents"
[[ -d "$CHECKOUT_ARG" ]] || iso_die "checkout not found: $CHECKOUT_ARG"
CHECKOUT="$(cd "$CHECKOUT_ARG" && pwd -P)"
readonly CHECKOUT
[[ -d "$CHECKOUT/scripts/deploy/isolated" ]] || iso_die "$CHECKOUT has no scripts/deploy/isolated (update it to a revision with the isolated deploy)"
cd /

as_owner() { sudo -u "$OWNER" -H -- env -i PATH="$ISO_SAFE_PATH" HOME="$OWNER_HOME" USER="$OWNER" "$@"; }
as_demo() { sudo -u "$ISO_DEMO_USER" -H -- env -i PATH="$ISO_SAFE_PATH" HOME="$ISO_STATE/runtime" USER="$ISO_DEMO_USER" LC_ALL=en_US.UTF-8 "$@"; }
demo_psql() { as_demo "$ISO_PG_BINDIR/psql" -h "$ISO_PG_SOCKET_DIR" -p "$ISO_PG_PORT" "$@"; }
wait_pg() {
  for _ in $(seq "$ISO_PG_WAIT_TRIES"); do
    as_demo "$ISO_PG_BINDIR/pg_isready" -q -h "$ISO_PG_SOCKET_DIR" -p "$ISO_PG_PORT" && return 0
    sleep 1
  done
  return 1
}

# ---------- preflight ----------
for tool in curl plutil launchctl lsof sandbox-exec realpath git; do command -v "$tool" >/dev/null || iso_die "$tool not found"; done
[[ -x "$ISO_PG_BINDIR/postgres" ]] || iso_die "postgresql@16 not found at $ISO_PG_BINDIR"
NODE_BIN="$(realpath "$ISO_BREW/opt/node/bin/node")"
PG_BIN="$(realpath "$ISO_PG_BINDIR/postgres")"
readonly NODE_BIN PG_BIN
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
(( NODE_MAJOR >= MIN_NODE_MAJOR )) || iso_die "node $MIN_NODE_MAJOR+ required (found $NODE_MAJOR)"
FREE_KB="$(df -Pk /usr/local | awk 'NR==2 {print $4}')"
(( FREE_KB >= MIN_FREE_KB )) || iso_die "less than 2 GiB free on /usr/local"
iso_log "checkout $CHECKOUT, build user $OWNER, node $NODE_BIN, postgres $PG_BIN"
# The Funnel origin comes from this machine's Tailscale (or NERVIX_PUBLIC_ORIGIN, passed as sudo NERVIX_PUBLIC_ORIGIN=...).
ISO_PUBLIC_ORIGIN="$(NERVIX_PUBLIC_ORIGIN="${NERVIX_PUBLIC_ORIGIN:-}" "$NODE_BIN" "$SCRIPT_DIR/../public-origin.mjs" "$ISO_FUNNEL_PORT")" \
  || iso_die "cannot work out the public origin (see the public-origin message above)"
readonly ISO_PUBLIC_ORIGIN
iso_log "public origin $ISO_PUBLIC_ORIGIN"

RENDERED="$(mktemp -d)"
STAMP="$(date +%Y%m%d%H%M%S)"
readonly RENDERED STAMP
cleanup_install() {
  rm -rf "$RENDERED"
  [[ -z "${STAGING:-}" ]] || rm -rf "$STAGING"
}
ISO_ON_EXIT=cleanup_install
iso_install_exit_traps

# ---------- 1. account and layout ----------
"$SCRIPT_DIR/create-user.sh"
"$SCRIPT_DIR/layout.sh"

# ---------- 2. build (as the checkout owner) ----------
if (( SKIP_BUILD == 0 )); then
  # shellcheck disable=SC2016  # expanded by the inner bash
  as_owner bash -c 'set -euo pipefail; source "$1/../lib.sh"; deploy_build "$2"' _ "$SCRIPT_DIR" "$CHECKOUT"
fi

# ---------- 3. release ----------
REV="$(as_owner git -C "$CHECKOUT" rev-parse --short=12 HEAD)"
[[ -z "$(as_owner git -C "$CHECKOUT" status --porcelain --untracked-files=no)" ]] || REV="${REV}-dirty$(date +%Y%m%d%H%M%S)"
readonly RELEASE="$ISO_RELEASES/$REV"
PREVIOUS="$(readlink "$ISO_CURRENT" 2>/dev/null || true)"
readonly PREVIOUS
# Upgrade: an isolated demo is installed and running (its daemons, a current release).
IS_UPGRADE=0
if [[ -n "$PREVIOUS" && -f "$ISO_DAEMON_DIR/$ISO_API_LABEL.plist" ]]; then IS_UPGRADE=1; fi
readonly IS_UPGRADE
UPGRADE_BACKUP="$ISO_BACKUP/upgrade-$STAMP"
readonly UPGRADE_BACKUP
OLD_COPY=""

# restore_current: current (and a same-revision release dir replaced in place) as before this run.
restore_current() {
  if [[ -n "$OLD_COPY" && -d "$OLD_COPY" ]]; then
    rm -rf "$RELEASE" && mv "$OLD_COPY" "$RELEASE" && OLD_COPY=""
  fi
  if [[ -n "$PREVIOUS" ]]; then
    ln -sfh "$PREVIOUS" "$ISO_CURRENT"
    iso_log "current is back on $PREVIOUS"
  elif [[ -L "$ISO_CURRENT" ]]; then
    rm -f "$ISO_CURRENT"
    iso_log "current removed (there was none before)"
  fi
}
# restore_daemon <label>: puts back the plist saved in UPGRADE_BACKUP if this
# run replaced it (booting the new one out), then makes sure it is loaded.
restore_daemon() {
  local label="$1" saved="$UPGRADE_BACKUP/$1.plist" dest="$ISO_DAEMON_DIR/$1.plist"
  if [[ -f "$saved" ]] && ! cmp -s "$saved" "$dest"; then
    iso_bootout "system/$label"
    install -o root -g wheel -m 644 "$saved" "$dest" || return 1
    iso_log "restored $label.plist from $UPGRADE_BACKUP"
  fi
  [[ -f "$dest" ]] || return 0
  iso_loaded "system/$label" || launchctl bootstrap system "$dest"
}
# restore_running_setup (upgrade): the running release's env files, demo-pg (ready) and demo-pf, as saved.
restore_running_setup() {
  local name ok=1
  for name in api web; do
    if [[ -f "$UPGRADE_BACKUP/$name.env" ]]; then cp -p "$UPGRADE_BACKUP/$name.env" "$ISO_ENV_DIR/$name.env" || ok=0; fi
  done
  restore_daemon "$ISO_PG_LABEL" || ok=0
  wait_pg || { iso_log "the demo Postgres is not ready"; ok=0; }
  restore_daemon "$ISO_PF_LABEL" || ok=0
  (( ok == 1 ))
}
# remove_new_daemons (first install): demo-pg and demo-pf out again, the anchor flushed.
remove_new_daemons() {
  local label ok=1
  for label in "$ISO_PF_LABEL" "$ISO_PG_LABEL"; do
    iso_bootout "system/$label"
    [[ -f "$ISO_DAEMON_DIR/$label.plist" ]] || continue
    if rm -f "$ISO_DAEMON_DIR/$label.plist"; then iso_log "removed $label.plist"; else ok=0; fi
  done
  if (( ANCHOR_LOADED == 1 )); then
    "$SCRIPT_DIR/pf-anchor.sh" unload || iso_log "warning: could not flush the pf anchor (harmless: it only blocks the demo ports off lo0)"
  fi
  (( ok == 1 ))
}
# Before step 6 nothing of the running demo is stopped: put back what this run changed.
recover_before_stop() {
  local ok=1
  restore_current || ok=0
  if (( IS_UPGRADE == 1 )); then
    if [[ -d "$UPGRADE_BACKUP" ]]; then restore_running_setup || ok=0; fi
  else
    remove_new_daemons || ok=0
    stash_env_files || ok=0
  fi
  (( ok == 1 )) || iso_log "the recovery did not complete cleanly; saved files in $ISO_BACKUP; see the README (Recovery)"
  (( ok == 1 ))
}
ANCHOR_LOADED=0
ISO_ON_FAILURE=recover_before_stop

STAGING="$ISO_RELEASES/.staging-$REV-$$"
rm -rf "$STAGING"
"$SCRIPT_DIR/stage-release.sh" "$CHECKOUT" "$STAGING"
chown -R root:wheel "$STAGING"
chmod -R u=rwX,go=rX "$STAGING"
if [[ -e "$RELEASE" ]]; then
  OLD_COPY="$ISO_RELEASES/.replaced-$REV-$$"
  mv "$RELEASE" "$OLD_COPY"
fi
mv "$STAGING" "$RELEASE"
STAGING=""
# First install: nothing runs from current yet (the demo-pg daemon of step 5 needs it).
# Upgrade: the running daemons keep the previous release until step 8 has succeeded.
if (( IS_UPGRADE == 0 )); then ln -sfh "releases/$REV" "$ISO_CURRENT"; fi
iso_log "release $RELEASE staged (previous: ${PREVIOUS:-none}; $( ((IS_UPGRADE == 1)) && echo upgrade || echo 'first install'))"

# The new release, its sandbox profile, the account and node work together before anything is stopped.
iso_set_node_sandbox "$NODE_BIN" "$RELEASE"
SMOKE="$(as_demo "${ISO_NODE_PROCESS_ENV[@]}" /usr/bin/sandbox-exec "${ISO_NODE_SANDBOX[@]}" \
  "$NODE_BIN" -e 'require("fs").readFileSync(process.argv[1]); try { require("fs").readdirSync("/Users"); console.log("OPEN") } catch { console.log("ok") }' \
  "$RELEASE/server/src/index.mjs" 2>&1)" || SMOKE="failed: $SMOKE"
[[ "$SMOKE" == "ok" ]] || iso_die "node does not run sandboxed as $ISO_DEMO_USER, or the sandbox does not hide /Users: $SMOKE"

# ---------- 4. environment files ----------
if (( IS_UPGRADE == 1 )); then
  # What rollback_upgrade puts back: the running release's env files and daemon plists.
  mkdir -p "$UPGRADE_BACKUP"
  chmod 700 "$UPGRADE_BACKUP"
  for label in "$ISO_PG_LABEL" "$ISO_API_LABEL" "$ISO_WEB_LABEL" "$ISO_PF_LABEL"; do
    if [[ -f "$ISO_DAEMON_DIR/$label.plist" ]]; then cp -p "$ISO_DAEMON_DIR/$label.plist" "$UPGRADE_BACKUP/"; fi
  done
  for name in api web; do
    if [[ -f "$ISO_ENV_DIR/$name.env" ]]; then cp -p "$ISO_ENV_DIR/$name.env" "$UPGRADE_BACKUP/"; fi
  done
  iso_log "saved the running daemon plists and env files to $UPGRADE_BACKUP"
fi
mkdir -p "$ISO_AGENT_BACKUP"
chmod 700 "$ISO_AGENT_BACKUP"
STAMPED="$ISO_BACKUP/launchagents-$(date +%Y%m%d%H%M%S)"
for label in "${ISO_AGENT_LABELS[@]}"; do
  if [[ -f "$AGENTS_DIR/$label.plist" ]]; then
    # backup/launchagents/ is what rollback restores; the stamped copy is never overwritten.
    cp -p "$AGENTS_DIR/$label.plist" "$ISO_AGENT_BACKUP/$label.plist"
    mkdir -p "$STAMPED" && cp -p "$AGENTS_DIR/$label.plist" "$STAMPED/"
    iso_log "backed up $label.plist to $ISO_AGENT_BACKUP"
  fi
done
old_env() {
  local plist="$ISO_AGENT_BACKUP/$1.plist"
  if [[ -f "$plist" ]] && plutil -extract EnvironmentVariables json -o - "$plist" 2>/dev/null; then return 0; fi
  echo '{}'
}
DATABASE_URL="postgres:///${ISO_DB_NAME}?host=${ISO_PG_SOCKET_DIR//\//%2F}&port=${ISO_PG_PORT}"
# OPENSSL_CONF/SSL_CERT_FILE are not here: node needs them before it reads an env file (the plists set them).
COMMON_ENV=(--set NODE_ENV=production --set "HOME=$ISO_STATE/runtime" --set "USER=$ISO_DEMO_USER"
  --unset OPENSSL_CONF --unset SSL_CERT_FILE)
# stash_env_files (first install only; nothing isolated runs yet): api.env and
# web.env, whether this run or an earlier failed install wrote them, move to
# backup/env-<stamp>/ (root only), and write_env's .<name>.env.<pid> temp files
# are removed, so a failed first install leaves env/ empty.
stash_env_files() {
  local name tmp dest="$ISO_BACKUP/env-$STAMP" ok=1
  for tmp in "$ISO_ENV_DIR"/.api.env.* "$ISO_ENV_DIR"/.web.env.*; do
    [[ -e "$tmp" ]] || continue
    if rm -f "$tmp"; then iso_log "removed ${tmp#"$ISO_PREFIX"/}"; else ok=0; fi
  done
  for name in api web; do
    [[ -f "$ISO_ENV_DIR/$name.env" ]] || continue
    { mkdir -p "$dest" && chmod 700 "$dest"; } || return 1
    if mv "$ISO_ENV_DIR/$name.env" "$dest/"; then iso_log "moved env/$name.env to $dest"; else ok=0; fi
  done
  (( ok == 1 ))
}
write_env() {
  local name="$1" label="$2"; shift 2
  local tmp="$ISO_ENV_DIR/.$name.env.$$"
  (umask 077 && old_env "$label" | "$NODE_BIN" "$SCRIPT_DIR/env-file.mjs" "${COMMON_ENV[@]}" "$@" > "$tmp")
  chown "root:$ISO_DEMO_GROUP" "$tmp"
  chmod 640 "$tmp"
  mv "$tmp" "$ISO_ENV_DIR/$name.env"
  iso_log "wrote $ISO_ENV_DIR/$name.env (variables: $(cut -d= -f1 "$ISO_ENV_DIR/$name.env" | tr '\n' ' '))"
}
write_env api "$ISO_API_LABEL" --set NERVIX_WORLD_PUBLIC_DEMO=1 --set "PORT=$ISO_API_PORT" \
  --set "DATABASE_URL=$DATABASE_URL" --set "PRESENCE_ALLOWED_ORIGINS=$ISO_PUBLIC_ORIGIN"
write_env web "$ISO_WEB_LABEL" --set "SERVE_PORT=$ISO_WEB_PORT" --set "API_URL=http://127.0.0.1:$ISO_API_PORT" \
  --set "DIST_DIR=$ISO_CURRENT/app/dist" --set "PUBLIC_ORIGIN=$ISO_PUBLIC_ORIGIN"

# ---------- 5. demo cluster ----------
PG_INIT_FLAGS=()
if (( IS_UPGRADE == 1 )); then
  # The cluster must already exist: a missing PG_VERSION (the demo owns state/) is never a reason to initdb.
  PG_INIT_FLAGS=(--no-initdb)
else
  # No demo process may run while initdb works in state/ (leftovers of an earlier, failed attempt).
  for label in "$ISO_API_LABEL" "$ISO_WEB_LABEL" "$ISO_PG_LABEL"; do iso_bootout "system/$label"; done
fi
# initdb starts postgres on a postgresql.conf the demo can write: always sandboxed (nervix-demo-pginit.sb).
PG_INIT_BINDIR="$(dirname "$PG_BIN")"
iso_set_pg_init_sandbox "$RELEASE" "$ISO_STATE" "$PG_INIT_BINDIR"
as_demo /usr/bin/sandbox-exec "${ISO_PG_INIT_SANDBOX[@]}" /bin/bash "$RELEASE/pg-init.sh" ${PG_INIT_FLAGS[@]+"${PG_INIT_FLAGS[@]}"} "$ISO_STATE" "$PG_INIT_BINDIR"
"$NODE_BIN" "$SCRIPT_DIR/render-plists.mjs" "$SCRIPT_DIR/launchd" "$RENDERED" \
  "CURRENT=$ISO_CURRENT" "RELEASES=$ISO_RELEASES" "STATE=$ISO_STATE" "ENV_DIR=$ISO_ENV_DIR" \
  "NODE_BIN=$NODE_BIN" "PG_BIN=$PG_BIN" "BREW=$ISO_BREW" "API_PORT=$ISO_API_PORT" "WEB_PORT=$ISO_WEB_PORT" \
  "DEMO_USER=$ISO_DEMO_USER" "DEMO_GROUP=$ISO_DEMO_GROUP" "PG_SOCKET=$ISO_PG_SOCKET" >/dev/null
for f in "$RENDERED"/*.plist; do plutil -lint -s "$f" || iso_die "invalid plist $f"; done

# install_daemon <label>: (re)installs and (re)starts one daemon from the rendered plists.
install_daemon() {
  local label="$1" dest="$ISO_DAEMON_DIR/$1.plist"
  if iso_loaded "system/$label" && cmp -s "$RENDERED/$label.plist" "$dest" && [[ "$label" == "$ISO_PG_LABEL" ]]; then
    iso_log "$label unchanged and running"
    return 0
  fi
  iso_bootout "system/$label"
  install -o root -g wheel -m 644 "$RENDERED/$label.plist" "$dest"
  launchctl bootstrap system "$dest"
  iso_log "started $label"
}
install_daemon "$ISO_PG_LABEL"
wait_pg || iso_die "demo Postgres did not start; see $ISO_STATE/logs/pg.err.log"
# From the new release: on an upgrade, current may still be a release without pf-anchor.sh.
ANCHOR_LOADED=1
/bin/bash "$RELEASE/pf-anchor.sh" load || iso_die "the pf anchor could not be loaded; not stopping anything (see the README, pf)"
install_daemon "$ISO_PF_LABEL"
/bin/bash "$RELEASE/pf-anchor.sh" check || iso_die "the pf anchor is not in place; not stopping anything (see the README, pf)"

# ---------- 6. stop the old services ----------
# First install: back to the LaunchAgents the demo ran as before.
rollback_first_install() {
  restore_current
  stash_env_files || iso_log "warning: could not move the env files out of $ISO_ENV_DIR"
  iso_log "first install did not complete; rolling back to the LaunchAgents"
  # --no-migrate: the checkout's migrations may be what just failed; the shared cluster gets no writes.
  "$SCRIPT_DIR/rollback-isolated.sh" --no-migrate
}
# Upgrade: back to the previous isolated release, never to the unsandboxed LaunchAgents.
rollback_upgrade() {
  local label ok=1
  iso_log "upgrade did not complete; returning to the previous isolated release $PREVIOUS"
  iso_bootout "system/$ISO_WEB_LABEL"
  iso_bootout "system/$ISO_API_LABEL"
  restore_current
  restore_running_setup || ok=0
  for label in "$ISO_API_LABEL" "$ISO_WEB_LABEL"; do restore_daemon "$label" || ok=0; done
  if deploy_health_check "$ISO_API_PORT" "$ISO_WEB_PORT" "$ISO_HEALTH_TRIES"; then
    iso_log "the previous isolated release $PREVIOUS is serving again (migrations already applied by the failed release stay applied)"
  else
    ok=0
  fi
  (( ok == 1 )) || iso_log "the previous isolated release did not come back cleanly; saved files in $UPGRADE_BACKUP; see the README (Recovery)"
  (( ok == 1 ))
}
if (( IS_UPGRADE == 1 )); then ISO_ON_FAILURE=rollback_upgrade; else ISO_ON_FAILURE=rollback_first_install; fi
iso_bootout "system/$ISO_WEB_LABEL"
iso_bootout "system/$ISO_API_LABEL"
for label in "${ISO_AGENT_LABELS[@]}"; do
  iso_bootout "$OWNER_DOMAIN/$label"
  rm -f "$AGENTS_DIR/$label.plist"
done
iso_wait_ports_free "$ISO_API_PORT" "$ISO_WEB_PORT" || iso_die "the demo ports are still taken by another process"

# ---------- 7. data (first run) ----------
# First run: the demo cluster has no populated demo database yet (a failed
# copy leaves at most an empty one, which migrate-db.sh replaces).
demo_db_populated() {
  [[ "$(demo_psql -d postgres -XAtc "SELECT 1 FROM pg_database WHERE datname = '${ISO_DB_NAME}'")" == "1" ]] \
    && [[ "$(demo_psql -d "$ISO_DB_NAME" -XAtc "SELECT to_regclass('public.users') IS NOT NULL")" == "t" ]]
}
if ! demo_db_populated; then
  if [[ "$(as_owner "$ISO_PG_BINDIR/psql" -h "$ISO_SHARED_PG_HOST" -p "$ISO_SHARED_PG_PORT" -d postgres -XAtc "SELECT 1 FROM pg_database WHERE datname = '${ISO_DB_NAME}'")" == "1" ]]; then
    iso_log "first run: copying $ISO_DB_NAME from the shared cluster"
    "$SCRIPT_DIR/migrate-db.sh" --pg-bindir "$ISO_PG_BINDIR" \
      --src-host "$ISO_SHARED_PG_HOST" --src-port "$ISO_SHARED_PG_PORT" --src-db "$ISO_DB_NAME" --src-user "$OWNER" \
      --dst-host "$ISO_PG_SOCKET_DIR" --dst-port "$ISO_PG_PORT" --dst-db "$ISO_DB_NAME" --dst-user "$ISO_DEMO_USER"
  elif [[ "$(demo_psql -d postgres -XAtc "SELECT 1 FROM pg_database WHERE datname = '${ISO_DB_NAME}'")" != "1" ]]; then
    iso_log "first run: no shared $ISO_DB_NAME to copy; creating an empty one"
    demo_psql -d postgres -XAtqc "CREATE DATABASE ${ISO_DB_NAME} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'en_US.UTF-8' LC_CTYPE 'en_US.UTF-8'"
  fi
fi

# ---------- 8. schema and seed (from the new release; ISO_NODE_SANDBOX uses its profile) ----------
deploy_apply_migrations "$RELEASE" demo_psql -d "$ISO_DB_NAME"
(cd "$RELEASE/server" && as_demo "${ISO_NODE_PROCESS_ENV[@]}" /usr/bin/sandbox-exec "${ISO_NODE_SANDBOX[@]}" \
  "$NODE_BIN" "--env-file=$ISO_ENV_DIR/api.env" "$RELEASE/server/seed/public-demo.mjs")
if (( IS_UPGRADE == 1 )); then ln -sfh "releases/$REV" "$ISO_CURRENT" && iso_log "current -> releases/$REV"; fi

# ---------- 9. services ----------
install_daemon "$ISO_API_LABEL"
install_daemon "$ISO_WEB_LABEL"
deploy_health_check "$ISO_API_PORT" "$ISO_WEB_PORT" "$ISO_HEALTH_TRIES" || iso_die "health check failed; see $ISO_STATE/logs"
for port in "$ISO_API_PORT" "$ISO_WEB_PORT"; do
  owner_of_listener="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -Fu 2>/dev/null | awk '/^u/ {print substr($0, 2); exit}')"
  [[ "$owner_of_listener" == "$(id -u "$ISO_DEMO_USER")" ]] || iso_die "port $port is not served by $ISO_DEMO_USER (uid $owner_of_listener)"
done
/bin/bash "$RELEASE/pf-anchor.sh" check || iso_die "the pf anchor is gone; the demo ports may be reachable off lo0"
iso_mark_completed

# ---------- cleanup and summary ----------
[[ -z "$OLD_COPY" ]] || rm -rf "$OLD_COPY"
KEEP="$(basename "$RELEASE")|$(basename "${PREVIOUS:-none}")"
# shellcheck disable=SC2012  # release names are plain [0-9a-z-]
ls -1t "$ISO_RELEASES" | { grep -vE "^(${KEEP})$" || true; } | tail -n +"$ISO_KEEP_RELEASES" | while IFS= read -r old; do
  rm -rf "${ISO_RELEASES:?}/$old" && iso_log "pruned release $old"
done
cat <<EOF
install-isolated: done
  release   $RELEASE (rev $REV; previous ${PREVIOUS:-none})
  daemons   system/$ISO_PG_LABEL, system/$ISO_API_LABEL, system/$ISO_WEB_LABEL (user $ISO_DEMO_USER, sandboxed)
  pf        anchor com.apple/nervix-world-demo (ports $ISO_API_PORT/$ISO_WEB_PORT only on lo0), kept by system/$ISO_PF_LABEL
  database  $ISO_DB_NAME on $ISO_PG_SOCKET (no TCP)
  ports     API 127.0.0.1:$ISO_API_PORT, web 127.0.0.1:$ISO_WEB_PORT (Funnel unchanged)
  logs      $ISO_STATE/logs
  backup    $ISO_AGENT_BACKUP (old LaunchAgents; removed from $AGENTS_DIR)
  rollback  sudo $SCRIPT_DIR/rollback-isolated.sh [--restore-data]
EOF
