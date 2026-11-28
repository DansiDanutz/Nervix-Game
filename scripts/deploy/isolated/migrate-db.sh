#!/usr/bin/env bash
# Nervix World isolated demo: copy one database between two Postgres clusters
# and verify it.
#
#   migrate-db.sh --src-host H --src-port P --src-db D [--src-user U]
#                 --dst-host H --dst-port P --dst-db D [--dst-user U]
#                 [--replace] [--pg-bindir DIR]
#
# Forward (install-isolated.sh): src = the shared cluster (/tmp, 5432, as
# davidai), dst = the demo cluster (state/pgsock, 5433, as _nervixdemo).
# Reverse (rollback-isolated.sh --restore-data): the other way round, with
# --replace, which renames the existing dst database to <db>_before_<stamp>
# instead of refusing (it never drops one).
#
# The source is only read: every source session runs with
# default_transaction_read_only=on, and only pg_dump and SELECTs go to it.
# The destination database is created from template0 with the source's
# encoding and locale, restored (--no-owner --no-acl, one transaction), and
# then every table's row count is compared with the source's. Stop the
# writers first (the installer does), or the counts can differ.
# --src-user/--dst-user: the OS user to run that side's client as (sudo -u),
# when it is not the current user. The dump stays in a private temp dir of the
# caller and is fed to pg_restore on stdin. Prints no row data.
set -euo pipefail

die() { printf 'migrate-db: error: %s\n' "$*" >&2; exit 1; }
log() { printf 'migrate-db: %s\n' "$*"; }

readonly NAME_RE='^[a-z_][a-z0-9_]*$'
readonly LOCALE_RE='^[A-Za-z0-9_.@-]+$'
readonly READ_ONLY_OPTIONS='-c default_transaction_read_only=on'

SRC_HOST="" SRC_PORT="" SRC_DB="" SRC_USER=""
DST_HOST="" DST_PORT="" DST_DB="" DST_USER=""
REPLACE=0
BINDIR=/opt/homebrew/opt/postgresql@16/bin
while [[ $# -gt 0 ]]; do
  case "$1" in
    --src-host) SRC_HOST="$2"; shift 2 ;;
    --src-port) SRC_PORT="$2"; shift 2 ;;
    --src-db) SRC_DB="$2"; shift 2 ;;
    --src-user) SRC_USER="$2"; shift 2 ;;
    --dst-host) DST_HOST="$2"; shift 2 ;;
    --dst-port) DST_PORT="$2"; shift 2 ;;
    --dst-db) DST_DB="$2"; shift 2 ;;
    --dst-user) DST_USER="$2"; shift 2 ;;
    --replace) REPLACE=1; shift ;;
    --pg-bindir) BINDIR="$2"; shift 2 ;;
    *) die "unknown argument $1" ;;
  esac
done
for v in SRC_HOST SRC_PORT SRC_DB DST_HOST DST_PORT DST_DB; do
  [[ -n "${!v}" ]] || die "missing --$(tr '[:upper:]_' '[:lower:]-' <<< "$v")"
done
[[ "$SRC_DB" =~ $NAME_RE && "$DST_DB" =~ $NAME_RE ]] || die "database names must match $NAME_RE"
[[ "$SRC_PORT" =~ ^[0-9]+$ && "$DST_PORT" =~ ^[0-9]+$ ]] || die "ports must be numbers"
[[ "$SRC_HOST:$SRC_PORT" != "$DST_HOST:$DST_PORT" ]] || die "source and destination are the same cluster"
for tool in psql pg_dump pg_restore; do [[ -x "$BINDIR/$tool" ]] || die "$tool not found in $BINDIR"; done

ME="$(id -un)"
# run_as <os-user> <command...>: the command as that user (sudo -u) unless it is us.
run_as() {
  local who="$1"; shift
  if [[ -z "$who" || "$who" == "$ME" ]]; then "$@"; else sudo -u "$who" -H -- "$@"; fi
}
src_psql() { run_as "$SRC_USER" env PGOPTIONS="$READ_ONLY_OPTIONS" "$BINDIR/psql" -h "$SRC_HOST" -p "$SRC_PORT" -X -q -v ON_ERROR_STOP=1 -At "$@"; }
dst_psql() { run_as "$DST_USER" "$BINDIR/psql" -h "$DST_HOST" -p "$DST_PORT" -X -q -v ON_ERROR_STOP=1 -At "$@"; }

# A client running as another user needs a cwd it may enter.
cd /

readonly TABLES_SQL="SELECT format('%I.%I', schemaname, tablename) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1"
# "<table>|<rows>" lines for every user table, in name order.
row_counts() {
  local side="$1" tables sql="" t
  tables="$("${side}_psql" -d "$2" -c "$TABLES_SQL")"
  [[ -n "$tables" ]] || return 0
  while IFS= read -r t; do
    sql+="${sql:+ UNION ALL }SELECT '$t', count(*) FROM $t"
  done <<< "$tables"
  "${side}_psql" -d "$2" -F '|' -c "SELECT * FROM (${sql}) AS c ORDER BY 1"
}

# ---------- source ----------
SRC_INFO="$(src_psql -d "$SRC_DB" -F '|' -c "SELECT pg_encoding_to_char(encoding), datcollate, datctype FROM pg_database WHERE datname = current_database()")" \
  || die "cannot read source database $SRC_DB on $SRC_HOST:$SRC_PORT"
IFS='|' read -r ENCODING COLLATE CTYPE <<< "$SRC_INFO"
[[ "$ENCODING" =~ $LOCALE_RE && "$COLLATE" =~ $LOCALE_RE && "$CTYPE" =~ $LOCALE_RE ]] || die "unexpected source encoding/locale"
log "source $SRC_DB on $SRC_HOST:$SRC_PORT ($ENCODING, $COLLATE)"

# ---------- destination ----------
if [[ "$(dst_psql -d postgres -c "SELECT 1 FROM pg_database WHERE datname = '${DST_DB}'")" == "1" ]]; then
  if (( REPLACE == 1 )); then
    KEEP="${DST_DB}_before_$(date +%Y%m%d%H%M%S)"
    dst_psql -d postgres -c "ALTER DATABASE \"${DST_DB}\" RENAME TO \"${KEEP}\"" || die "cannot rename $DST_DB (is something still connected?)"
    log "kept the previous destination database as $KEEP"
  elif [[ -z "$(dst_psql -d "$DST_DB" -c "$TABLES_SQL")" ]]; then
    dst_psql -d postgres -c "DROP DATABASE \"${DST_DB}\""
    log "dropped the empty destination database $DST_DB"
  else
    die "destination $DST_DB already has tables; use --replace to keep it under another name"
  fi
fi
dst_psql -d postgres -c "CREATE DATABASE \"${DST_DB}\" TEMPLATE template0 ENCODING '${ENCODING}' LC_COLLATE '${COLLATE}' LC_CTYPE '${CTYPE}'"

# ---------- copy ----------
WORK="$(umask 077 && mktemp -d "${TMPDIR:-/tmp}/nervix-migrate.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
run_as "$SRC_USER" env PGOPTIONS="$READ_ONLY_OPTIONS" "$BINDIR/pg_dump" -h "$SRC_HOST" -p "$SRC_PORT" -d "$SRC_DB" \
  -Fc --no-owner --no-acl > "$WORK/db.dump" || die "pg_dump failed"
log "dumped $(wc -c < "$WORK/db.dump" | tr -d ' ') bytes"
run_as "$DST_USER" "$BINDIR/pg_restore" -h "$DST_HOST" -p "$DST_PORT" -d "$DST_DB" \
  --no-owner --no-acl --exit-on-error --single-transaction < "$WORK/db.dump" || die "pg_restore failed"

# ---------- verify ----------
SRC_COUNTS="$(row_counts src "$SRC_DB")"
DST_COUNTS="$(row_counts dst "$DST_DB")"
if [[ "$SRC_COUNTS" != "$DST_COUNTS" ]]; then
  diff <(printf '%s\n' "$SRC_COUNTS") <(printf '%s\n' "$DST_COUNTS") >&2 || true
  die "row counts differ between source and destination (left: source)"
fi
TABLES=0 ROWS=0
if [[ -n "$SRC_COUNTS" ]]; then
  while IFS='|' read -r _ n; do TABLES=$((TABLES + 1)); ROWS=$((ROWS + n)); done <<< "$SRC_COUNTS"
fi
log "verified: $TABLES tables, $ROWS rows, every count matches"
