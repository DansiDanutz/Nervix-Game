# shellcheck shell=bash
# Nervix World isolated demo: names, paths and ports shared by
# install-isolated.sh and rollback-isolated.sh. Source it; defines values only.
# shellcheck disable=SC2034  # every value here is used by the scripts that source it

readonly ISO_PREFIX=/usr/local/nervix-demo
readonly ISO_RELEASES="$ISO_PREFIX/releases"
readonly ISO_CURRENT="$ISO_PREFIX/current"
readonly ISO_STATE="$ISO_PREFIX/state"
readonly ISO_ENV_DIR="$ISO_PREFIX/env"
readonly ISO_BACKUP="$ISO_PREFIX/backup"
readonly ISO_AGENT_BACKUP="$ISO_BACKUP/launchagents"
readonly ISO_DEMO_USER=_nervixdemo
readonly ISO_DEMO_GROUP=_nervixdemo

readonly ISO_BREW=/opt/homebrew
readonly ISO_PG_BINDIR="$ISO_BREW/opt/postgresql@16/bin"
readonly ISO_PG_PORT=5433
readonly ISO_PG_SOCKET_DIR="$ISO_STATE/pgsock"
readonly ISO_PG_SOCKET="$ISO_PG_SOCKET_DIR/.s.PGSQL.$ISO_PG_PORT"
readonly ISO_DB_NAME=nervix_world_demo
# The shared Homebrew cluster the demo leaves (read with pg_dump only).
readonly ISO_SHARED_PG_HOST=/tmp
readonly ISO_SHARED_PG_PORT=5432
# The NOSUPERUSER role rollback --restore-data loads the (untrusted) demo data as.
readonly ISO_RESTORE_ROLE=nervix_demo_restore

readonly ISO_API_PORT=28810
readonly ISO_WEB_PORT=28811
readonly ISO_PUBLIC_ORIGIN="https://dans-mac-studio.tailc56ca0.ts.net:10000"

readonly ISO_DAEMON_DIR=/Library/LaunchDaemons
readonly ISO_PG_LABEL=com.nervix.world.demo-pg
readonly ISO_API_LABEL=com.nervix.world.demo-api
readonly ISO_WEB_LABEL=com.nervix.world.demo-web
# The old per-user LaunchAgents (same labels as the api/web daemons, other domain).
readonly ISO_AGENT_LABELS=("$ISO_API_LABEL" "$ISO_WEB_LABEL")
readonly ISO_HEALTH_TRIES=60
readonly ISO_PORT_WAIT_TRIES=40
readonly ISO_PG_WAIT_TRIES=60
readonly ISO_KEEP_RELEASES=3
readonly ISO_SAFE_PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin

iso_log() { printf '%s: %s\n' "${ISO_SCRIPT:-isolated}" "$*"; }
iso_die() { printf '%s: error: %s\n' "${ISO_SCRIPT:-isolated}" "$*" >&2; exit 1; }

# iso_set_node_sandbox <node-bin>: sets ISO_NODE_SANDBOX to the sandbox-exec
# arguments for nervix-demo.sb, the same ones the api/web daemons use.
# (An array, not a function's output: /bin/bash 3.2 under sudo has no mapfile.)
iso_set_node_sandbox() {
  ISO_NODE_SANDBOX=(-f "$ISO_CURRENT/nervix-demo.sb"
    -D "RELEASES=$ISO_RELEASES" -D "CURRENT=$ISO_CURRENT" -D "STATE=$ISO_STATE" -D "ENV_DIR=$ISO_ENV_DIR"
    -D "NODE_BIN=$1" -D "BREW=$ISO_BREW" -D "API_PORT=$ISO_API_PORT" -D "WEB_PORT=$ISO_WEB_PORT")
}

# The process environment the plists give the node services (env-file is read too late for OpenSSL).
readonly ISO_NODE_PROCESS_ENV=("OPENSSL_CONF=$ISO_CURRENT/openssl.cnf" "SSL_CERT_FILE=$ISO_BREW/etc/ca-certificates/cert.pem")

iso_listener_pids() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null || true; }

# Waits until nothing listens on the given ports; returns 1 when one stays taken.
iso_wait_ports_free() {
  local port
  for port in "$@"; do
    for _ in $(seq "$ISO_PORT_WAIT_TRIES"); do
      [[ -z "$(iso_listener_pids "$port")" ]] && break
      sleep 0.5
    done
    [[ -z "$(iso_listener_pids "$port")" ]] || { iso_log "port $port is still in use (pid $(iso_listener_pids "$port" | tr '\n' ' '))"; return 1; }
  done
}

iso_loaded() { launchctl print "$1" >/dev/null 2>&1; }
iso_bootout() { if iso_loaded "$1"; then launchctl bootout "$1" 2>/dev/null || true; iso_log "stopped $1"; fi; }
