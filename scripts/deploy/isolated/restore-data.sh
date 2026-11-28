#!/usr/bin/env bash
# Nervix World isolated demo: bring the demo's DATA back into the shared
# cluster (rollback-isolated.sh --restore-data). The demo database is
# UNTRUSTED: a compromised API is superuser of its own cluster and can put any
# function, constraint or trigger in it. So no DDL from it ever reaches the
# shared cluster, and nothing from it runs as a superuser there.
#
#   restore-data.sh --migrations-from <release-dir>
#                   --src-host H --src-port P --src-db D [--src-user U]
#                   --dst-host H --dst-port P --dst-db D [--dst-user U]
#                   --dst-admin-role R --restore-role R [--pg-bindir DIR]
#
# 1. (admin role, trusted SQL only) Makes sure --restore-role exists as a
#    LOGIN role with nothing else (NOSUPERUSER, NOCREATEDB, NOCREATEROLE,
#    NOREPLICATION, NOBYPASSRLS, member of nothing); refuses if it has more.
# 2. (admin) Creates a staging database <dst-db>_restore_<stamp> from
#    template0 and builds its schema from the release's own migrations
#    (<release-dir>/server/db/migrations, root-owned in production) with
#    lib.sh deploy_apply_migrations. The demo's ledger must list exactly those
#    migrations, so the columns match.
# 3. Dumps from the demo only `pg_dump --data-only -Fc` of the staging
#    schema's public tables (the allowlist; the ledger excluded), and lists it
#    with `pg_restore -l` as the source user. Any entry other than TABLE DATA
#    or SEQUENCE SET of an allowlisted name rejects the whole dump.
# 4. Grants the restore role INSERT on the allowlisted tables and UPDATE on
#    the sequences only, and loads the data as that role (pg_restore
#    --data-only --single-transaction): even if something slipped through, it
#    runs without superuser and can touch only that staging database.
# 5. Checks that the staging schema did not change during the load (a
#    fingerprint of its classes, functions, triggers, rules, constraints,
#    policies, extensions and event triggers), compares every allowlisted
#    table's row count with the demo's, then revokes the grants.
# 6. (admin) Renames the current <dst-db> to <dst-db>_before_<stamp> (kept,
#    never dropped) and the staging database to <dst-db>. On any failure
#    before that, the staging database is dropped and <dst-db> is untouched.
#
# The source is only read (default_transaction_read_only=on). Prints no row data.
# Test seam: NERVIX_RESTORE_PG_DUMP names the pg_dump to run (restore-data.test.mjs).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
readonly SCRIPT_DIR
die() { printf 'restore-data: error: %s\n' "$*" >&2; exit 1; }
log() { printf 'restore-data: %s\n' "$*"; }
deploy_log() { log "$@"; }
deploy_fail() { die "$@"; }
# shellcheck source=scripts/deploy/lib.sh
source "$SCRIPT_DIR/../lib.sh"

readonly NAME_RE='^[a-z_][a-z0-9_]*$'
readonly LOCALE_RE='^[A-Za-z0-9_.@-]+$'
readonly READ_ONLY_OPTIONS='-c default_transaction_read_only=on'
# Entries a --data-only dump of plain tables may hold; anything else is refused.
readonly TOC_DATA_RE='^[0-9]+; [0-9]+ [0-9]+ (TABLE DATA|SEQUENCE SET) public ([a-z_][a-z0-9_]*) [^ ]*$'

SRC_HOST="" SRC_PORT="" SRC_DB="" SRC_USER=""
DST_HOST="" DST_PORT="" DST_DB="" DST_USER=""
ADMIN_ROLE="" RESTORE_ROLE="" MIGRATIONS_FROM=""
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
    --dst-admin-role) ADMIN_ROLE="$2"; shift 2 ;;
    --restore-role) RESTORE_ROLE="$2"; shift 2 ;;
    --migrations-from) MIGRATIONS_FROM="$2"; shift 2 ;;
    --pg-bindir) BINDIR="$2"; shift 2 ;;
    *) die "unknown argument $1" ;;
  esac
done
for v in SRC_HOST SRC_PORT SRC_DB DST_HOST DST_PORT DST_DB ADMIN_ROLE RESTORE_ROLE MIGRATIONS_FROM; do
  [[ -n "${!v}" ]] || die "missing --$(tr '[:upper:]_' '[:lower:]-' <<< "$v" | sed 's/^admin-role$/dst-admin-role/')"
done
for v in SRC_DB DST_DB ADMIN_ROLE RESTORE_ROLE; do
  [[ "${!v}" =~ $NAME_RE ]] || die "database and role names must match $NAME_RE"
done
[[ "$ADMIN_ROLE" != "$RESTORE_ROLE" ]] || die "the restore role must not be the admin role"
[[ "$SRC_PORT" =~ ^[0-9]+$ && "$DST_PORT" =~ ^[0-9]+$ ]] || die "ports must be numbers"
[[ "$SRC_HOST:$SRC_PORT" != "$DST_HOST:$DST_PORT" ]] || die "source and destination are the same cluster"
readonly MIGRATIONS_DIR="$MIGRATIONS_FROM/server/db/migrations"
[[ -d "$MIGRATIONS_DIR" ]] || die "no migrations in $MIGRATIONS_DIR"
PG_DUMP="${NERVIX_RESTORE_PG_DUMP:-$BINDIR/pg_dump}"
for tool in psql pg_restore; do [[ -x "$BINDIR/$tool" ]] || die "$tool not found in $BINDIR"; done
[[ -x "$PG_DUMP" ]] || die "pg_dump not found: $PG_DUMP"

ME="$(id -un)"
STAMP="$(date +%Y%m%d%H%M%S)"
readonly ME STAMP
readonly STAGING="${DST_DB}_restore_${STAMP}"
readonly KEEP="${DST_DB}_before_${STAMP}"
run_as() {
  local who="$1"; shift
  if [[ -z "$who" || "$who" == "$ME" ]]; then "$@"; else sudo -u "$who" -H -- "$@"; fi
}
src_psql() { run_as "$SRC_USER" env PGOPTIONS="$READ_ONLY_OPTIONS" "$BINDIR/psql" -h "$SRC_HOST" -p "$SRC_PORT" -X -q -v ON_ERROR_STOP=1 -At "$@"; }
# Trusted statements only (no text from the demo): DDL, grants, renames.
admin_psql() { run_as "$DST_USER" "$BINDIR/psql" -h "$DST_HOST" -p "$DST_PORT" -U "$ADMIN_ROLE" -X -q -v ON_ERROR_STOP=1 -At "$@"; }
cd /

# ---------- 1. the restore role ----------
ROLE_STATE="$(admin_psql -d postgres -F '|' -c "SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR NOT rolcanlogin,
  EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) FROM pg_roles r WHERE rolname = '${RESTORE_ROLE}'")" \
  || die "cannot reach the destination cluster on $DST_HOST:$DST_PORT as $ADMIN_ROLE"
if [[ -z "$ROLE_STATE" ]]; then
  admin_psql -d postgres -c "CREATE ROLE ${RESTORE_ROLE} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT"
  log "created role $RESTORE_ROLE (LOGIN only)"
elif [[ "$ROLE_STATE" != "f|f" ]]; then
  die "role $RESTORE_ROLE exists with more than LOGIN (superuser, createdb, createrole, replication, bypassrls or a membership); fix it by hand"
fi

# ---------- 2. staging database with the trusted schema ----------
SRC_INFO="$(src_psql -d "$SRC_DB" -F '|' -c "SELECT pg_encoding_to_char(encoding), datcollate, datctype FROM pg_database WHERE datname = current_database()")" \
  || die "cannot read the demo database $SRC_DB on $SRC_HOST:$SRC_PORT"
IFS='|' read -r ENCODING COLLATE CTYPE <<< "$SRC_INFO"
[[ "$ENCODING" =~ $LOCALE_RE && "$COLLATE" =~ $LOCALE_RE && "$CTYPE" =~ $LOCALE_RE ]] || die "unexpected source encoding/locale"

WORK="$(umask 077 && mktemp -d "${TMPDIR:-/tmp}/nervix-restore.XXXXXX")"
STAGING_CREATED=0
OLD_RENAMED=0
SWAPPED=0
cleanup() {
  rm -rf "$WORK"
  if (( OLD_RENAMED == 1 && SWAPPED == 0 )); then
    if admin_psql -d postgres -c "ALTER DATABASE \"${KEEP}\" RENAME TO \"${DST_DB}\"" >/dev/null 2>&1; then
      log "put $KEEP back as $DST_DB"
    else
      log "could not rename $KEEP back to $DST_DB; do it by hand"
    fi
  fi
  if (( STAGING_CREATED == 1 && SWAPPED == 0 )); then
    if admin_psql -d postgres -c "DROP DATABASE IF EXISTS \"${STAGING}\"" >/dev/null 2>&1; then
      log "dropped the staging database $STAGING"
    else
      log "could not drop $STAGING; drop it by hand"
    fi
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 129' HUP
trap 'exit 143' TERM

admin_psql -d postgres -c "CREATE DATABASE \"${STAGING}\" OWNER \"${ADMIN_ROLE}\" TEMPLATE template0 ENCODING '${ENCODING}' LC_COLLATE '${COLLATE}' LC_CTYPE '${CTYPE}'"
STAGING_CREATED=1
admin_psql -d "$STAGING" -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO PUBLIC"
deploy_apply_migrations "$MIGRATIONS_FROM" admin_psql -d "$STAGING"

RELEASE_LEDGER="$(for f in "$MIGRATIONS_DIR"/*.sql; do basename "$f"; done | LC_ALL=C sort)"
DEMO_LEDGER="$(src_psql -d "$SRC_DB" -c "SELECT filename FROM public.${DEPLOY_LEDGER_TABLE}" | LC_ALL=C sort)" \
  || die "the demo database has no migration ledger"
[[ "$DEMO_LEDGER" == "$RELEASE_LEDGER" ]] || die "the demo database's migrations differ from the release's ($MIGRATIONS_DIR); refusing"

TABLES="$(admin_psql -d "$STAGING" -c "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '${DEPLOY_LEDGER_TABLE}' ORDER BY 1")"
SEQUENCES="$(admin_psql -d "$STAGING" -c "SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1")"
[[ -n "$TABLES" ]] || die "the release's migrations create no tables"
while IFS= read -r t; do [[ "$t" =~ $NAME_RE ]] || die "unexpected table name in the trusted schema: $t"; done <<< "$TABLES"
readonly FINGERPRINT_SQL="SELECT md5(string_agg(x, '|' ORDER BY x)) FROM (
  SELECT 'class:' || c.oid::regclass::text || ':' || c.relkind::text || ':' || c.relowner::regrole::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
  UNION ALL SELECT 'proc:' || p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
  UNION ALL SELECT 'trigger:' || tgrelid::regclass::text || ':' || tgname FROM pg_trigger
  UNION ALL SELECT 'rule:' || ev_class::regclass::text || ':' || rulename FROM pg_rewrite WHERE ev_class >= 16384
  UNION ALL SELECT 'constraint:' || conrelid::regclass::text || ':' || conname FROM pg_constraint WHERE connamespace >= 16384
  UNION ALL SELECT 'policy:' || polrelid::regclass::text || ':' || polname FROM pg_policy
  UNION ALL SELECT 'event:' || evtname FROM pg_event_trigger
  UNION ALL SELECT 'ext:' || extname FROM pg_extension
  UNION ALL SELECT 'nsp:' || nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg_temp%' AND nspname NOT LIKE 'pg_toast_temp%') AS s(x)"
FINGERPRINT="$(admin_psql -d "$STAGING" -c "$FINGERPRINT_SQL")"

# ---------- 3. data-only dump, checked entry by entry ----------
TABLE_ARGS=()
while IFS= read -r t; do TABLE_ARGS+=(-t "public.$t"); done <<< "$TABLES"
run_as "$SRC_USER" env PGOPTIONS="$READ_ONLY_OPTIONS" "$PG_DUMP" -h "$SRC_HOST" -p "$SRC_PORT" -d "$SRC_DB" \
  -Fc --data-only --no-owner --no-acl "${TABLE_ARGS[@]}" > "$WORK/data.dump" || die "pg_dump failed"
log "dumped $(wc -c < "$WORK/data.dump" | tr -d ' ') bytes of data"
TOC="$(run_as "$SRC_USER" "$BINDIR/pg_restore" -l < "$WORK/data.dump")" || die "pg_restore -l could not read the dump"
BAD=()
while IFS= read -r line; do
  [[ -z "$line" || "$line" == \;* ]] && continue
  if [[ "$line" =~ $TOC_DATA_RE ]]; then
    kind="${BASH_REMATCH[1]}" name="${BASH_REMATCH[2]}"
    if [[ "$kind" == "TABLE DATA" ]] && grep -qxF "$name" <<< "$TABLES"; then continue; fi
    if [[ "$kind" == "SEQUENCE SET" ]] && grep -qxF "$name" <<< "$SEQUENCES"; then continue; fi
  fi
  BAD+=("$(cut -d' ' -f4- <<< "$line")")
done <<< "$TOC"
if (( ${#BAD[@]} > 0 )); then
  printf 'restore-data: unexpected dump entry: %s\n' "${BAD[@]}" >&2
  die "refusing the demo dump: it has entries other than table and sequence data of the trusted schema"
fi

# ---------- 4. load as the restore role ----------
# "public.a,public.b" from one name per line.
qualified_list() { awk 'NF { printf "%s%s", (n++ ? "," : ""), "public." $0 }' <<< "$1"; }
TABLE_LIST="$(qualified_list "$TABLES")"
admin_psql -d "$STAGING" -c "GRANT INSERT ON ${TABLE_LIST} TO ${RESTORE_ROLE}"
if [[ -n "$SEQUENCES" ]]; then
  admin_psql -d "$STAGING" -c "GRANT UPDATE ON SEQUENCE $(qualified_list "$SEQUENCES") TO ${RESTORE_ROLE}"
fi
run_as "$DST_USER" "$BINDIR/pg_restore" -h "$DST_HOST" -p "$DST_PORT" -U "$RESTORE_ROLE" -d "$STAGING" \
  --data-only --no-owner --no-acl --exit-on-error --single-transaction < "$WORK/data.dump" || die "pg_restore of the data failed"
admin_psql -d "$STAGING" -c "REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${RESTORE_ROLE}; REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${RESTORE_ROLE}"

# ---------- 5. verify ----------
[[ "$(admin_psql -d "$STAGING" -c "$FINGERPRINT_SQL")" == "$FINGERPRINT" ]] || die "the staging schema changed during the data load; refusing"
COUNT_SQL="$(while IFS= read -r t; do printf "SELECT '%s', count(*) FROM public.%s UNION ALL " "$t" "$t"; done <<< "$TABLES")"
COUNT_SQL="SELECT * FROM (${COUNT_SQL% UNION ALL }) AS c ORDER BY 1"
SRC_COUNTS="$(src_psql -d "$SRC_DB" -F '|' -c "$COUNT_SQL")" || die "cannot count the demo's rows"
DST_COUNTS="$(admin_psql -d "$STAGING" -F '|' -c "$COUNT_SQL")"
if [[ "$SRC_COUNTS" != "$DST_COUNTS" ]]; then
  diff <(printf '%s\n' "$SRC_COUNTS") <(printf '%s\n' "$DST_COUNTS") >&2 || true
  die "row counts differ between the demo and the staging copy (left: demo)"
fi
NTABLES=0 NROWS=0
while IFS='|' read -r _ n; do NTABLES=$((NTABLES + 1)); NROWS=$((NROWS + n)); done <<< "$SRC_COUNTS"
log "verified: $NTABLES tables, $NROWS rows, every count matches"

# ---------- 6. swap ----------
if [[ "$(admin_psql -d postgres -c "SELECT 1 FROM pg_database WHERE datname = '${DST_DB}'")" == "1" ]]; then
  admin_psql -d postgres -c "ALTER DATABASE \"${DST_DB}\" RENAME TO \"${KEEP}\"" || die "cannot rename $DST_DB (is something still connected?)"
  OLD_RENAMED=1
  log "kept the previous $DST_DB as $KEEP"
fi
admin_psql -d postgres -c "ALTER DATABASE \"${STAGING}\" RENAME TO \"${DST_DB}\""
SWAPPED=1
log "restored the demo data into $DST_DB on $DST_HOST:$DST_PORT (schema from $MIGRATIONS_DIR)"
