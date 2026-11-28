#!/usr/bin/env bash
# Nervix World public demo: create (or re-assert) the demo's own Postgres cluster.
#
#   pg-init.sh <state-dir> [pg-bindir]
#
# Run it as the user that owns the cluster (_nervixdemo in production: the
# installer runs it through sudo -u; the tests run it as themselves). It
# initdb's <state-dir>/pgdata once, then (every run) rewrites the managed
# settings: no TCP (listen_addresses=''), one unix socket in <state-dir>/pgsock
# (mode 700) on port 5433, and a pg_hba with only "local all all peer".
# Idempotent; it never starts or stops the server.
set -euo pipefail

readonly PG_PORT="${NERVIX_DEMO_PG_PORT:-5433}"
readonly MANAGED_CONF=nervix-demo.conf
readonly LOCALE=en_US.UTF-8

die() { printf 'pg-init: error: %s\n' "$*" >&2; exit 1; }
log() { printf 'pg-init: %s\n' "$*"; }

[[ $# -ge 1 && $# -le 2 ]] || die "usage: pg-init.sh <state-dir> [pg-bindir]"
STATE="$1"
BINDIR="${2:-/opt/homebrew/opt/postgresql@16/bin}"
[[ "$STATE" == /* ]] || die "state dir must be absolute: $STATE"
[[ "$STATE" != *[\'\"\\]* ]] || die "state dir has quote characters: $STATE"
[[ -d "$STATE" ]] || die "state dir not found: $STATE"
[[ -x "$BINDIR/initdb" ]] || die "initdb not found in $BINDIR"
[[ "$(id -u)" -ne 0 ]] || die "run as the cluster owner, not root"

readonly PGDATA="$STATE/pgdata"
readonly PGSOCK="$STATE/pgsock"
readonly MAX_SOCKET_PATH=103
SOCKET_PATH="$PGSOCK/.s.PGSQL.$PG_PORT"
(( ${#SOCKET_PATH} <= MAX_SOCKET_PATH )) || die "socket path longer than $MAX_SOCKET_PATH bytes: $SOCKET_PATH"
mkdir -p "$PGSOCK"
chmod 700 "$STATE" "$PGSOCK"

if [[ ! -f "$PGDATA/PG_VERSION" ]]; then
  log "initdb $PGDATA"
  "$BINDIR/initdb" -D "$PGDATA" --encoding=UTF8 --locale="$LOCALE" \
    --auth-local=peer --auth-host=reject --no-instructions >/dev/null
fi
chmod 700 "$PGDATA"

cat > "$PGDATA/$MANAGED_CONF" <<EOF
# Managed by scripts/deploy/isolated/pg-init.sh; rewritten on every run.
listen_addresses = ''
port = $PG_PORT
unix_socket_directories = '$PGSOCK'
unix_socket_permissions = 0700
password_encryption = 'scram-sha-256'
log_destination = 'stderr'
logging_collector = off
EOF
INCLUDE_LINE="include '$MANAGED_CONF'"
grep -qxF "$INCLUDE_LINE" "$PGDATA/postgresql.conf" || printf '\n%s\n' "$INCLUDE_LINE" >> "$PGDATA/postgresql.conf"

cat > "$PGDATA/pg_hba.conf" <<'EOF'
# Managed by scripts/deploy/isolated/pg-init.sh. Unix socket only, peer auth:
# the socket directory is mode 700, so only the cluster owner reaches it.
# TYPE  DATABASE  USER  METHOD
local   all       all   peer
EOF
chmod 600 "$PGDATA/pg_hba.conf" "$PGDATA/$MANAGED_CONF"
log "cluster ready: $PGDATA (socket $PGSOCK/.s.PGSQL.$PG_PORT, no TCP)"
