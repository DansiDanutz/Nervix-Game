#!/usr/bin/env bash
# Nervix World public demo: build, database, seed and launchd agents. Idempotent.
#
#   scripts/deploy/install.sh <checkout> [--funnel]
#
# <checkout> is a stable checkout (e.g. a git worktree of main), never the dev
# worktree. Everything runs from that checkout: its app/dist, its server and
# its launchd templates. --funnel also exposes the web server on
# https://<host>:10000 through Tailscale Funnel; without it the command is printed.
#
# Touches only: <checkout>/app/dist, node_modules in <checkout>, the
# nervix_world_demo database, ~/Library/LaunchAgents/com.nervix.world.demo-*.plist,
# ~/Library/Logs/nervix-world-demo/, ports 28810 and 28811 (and Funnel port
# 10000 with --funnel). Never prints secrets: the services get a fixed,
# secret-free environment. Undo with scripts/deploy/rollback.sh.
set -euo pipefail

readonly API_PORT=28810
readonly WEB_PORT=28811
readonly FUNNEL_PORT=10000
readonly DB_NAME=nervix_world_demo
readonly PG_HOST=/tmp
readonly DATABASE_URL="postgres:///${DB_NAME}?host=%2Ftmp"
readonly PUBLIC_ORIGIN="https://dans-mac-studio.tailc56ca0.ts.net:${FUNNEL_PORT}"
readonly LABELS=(com.nervix.world.demo-api com.nervix.world.demo-web)
readonly LOG_DIR="${HOME}/Library/Logs/nervix-world-demo"
readonly AGENTS_DIR="${HOME}/Library/LaunchAgents"
readonly MIN_FREE_KB=$((2 * 1024 * 1024))
readonly MIN_NODE_MAJOR=20
readonly HEALTH_TRIES=30
readonly PORT_WAIT_TRIES=20
UID_NUM="$(id -u)"
readonly UID_NUM
readonly DOMAIN="gui/${UID_NUM}"

log() { printf 'install: %s\n' "$*"; }
die() { printf 'install: error: %s\n' "$*" >&2; exit 1; }

usage() { die "usage: install.sh <checkout> [--funnel]"; }

CHECKOUT_ARG=""
FUNNEL=0
for arg in "$@"; do
  case "$arg" in
    --funnel) FUNNEL=1 ;;
    -*) usage ;;
    *) [[ -z "$CHECKOUT_ARG" ]] || usage; CHECKOUT_ARG="$arg" ;;
  esac
done
[[ -n "$CHECKOUT_ARG" ]] || usage
[[ "$UID_NUM" -ne 0 ]] || die "run as your user, not root (user launch agents)"
[[ -d "$CHECKOUT_ARG" ]] || die "checkout not found: $CHECKOUT_ARG"
CHECKOUT="$(cd "$CHECKOUT_ARG" && pwd -P)"
readonly CHECKOUT
[[ "$CHECKOUT" != *[\|\&\<\>\"\']* ]] || die "checkout path has characters that cannot go into a plist: $CHECKOUT"
for f in server/src/index.mjs server/src/public-demo.mjs server/seed/public-demo.mjs scripts/deploy/serve.mjs scripts/deploy/precompress.mjs \
  scripts/deploy/launchd/com.nervix.world.demo-api.plist.template scripts/deploy/launchd/com.nervix.world.demo-web.plist.template; do
  [[ -f "$CHECKOUT/$f" ]] || die "checkout lacks $f (is it a public-demo-capable revision?)"
done
if [[ -n "$(git -C "$CHECKOUT" status --porcelain --untracked-files=no 2>/dev/null || true)" ]]; then
  log "warning: $CHECKOUT has uncommitted changes; deploying them as they are"
fi
log "checkout $CHECKOUT at $(git -C "$CHECKOUT" rev-parse --short HEAD 2>/dev/null || echo unknown)"

# ---------- preflight ----------
for tool in node pnpm psql createdb curl plutil launchctl lsof; do
  command -v "$tool" >/dev/null || die "$tool not found on PATH"
done
NODE_FOUND="$(command -v node)"
# Resolve wrappers to the real binary, so launchd runs node itself.
NODE_BIN="$("$NODE_FOUND" -p 'process.execPath')"
readonly NODE_BIN
[[ -x "$NODE_BIN" ]] || die "node binary not executable: $NODE_BIN"
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
(( NODE_MAJOR >= MIN_NODE_MAJOR )) || die "node $MIN_NODE_MAJOR+ required (found $NODE_MAJOR)"
FREE_KB="$(df -Pk "$CHECKOUT" | awk 'NR==2 {print $4}')"
(( FREE_KB >= MIN_FREE_KB )) || die "less than 2 GiB free on the checkout volume"
psql -h "$PG_HOST" -d postgres -X -Atqc 'SELECT 1' >/dev/null || die "Postgres is not reachable on $PG_HOST"
log "node $NODE_BIN ($("$NODE_BIN" --version))"

# ---------- build ----------
log "installing dependencies and building the client"
export CI=true
(cd "$CHECKOUT/server" && pnpm install --frozen-lockfile --prod --silent)
(cd "$CHECKOUT/app" && pnpm install --frozen-lockfile --silent)
# VITE_WS_URL unset: the client uses same-origin wss://<host>/presence.
(cd "$CHECKOUT/app" && env -u VITE_WS_URL -u VITE_API_TARGET pnpm exec vite build --logLevel warn)
[[ -f "$CHECKOUT/app/dist/index.html" ]] || die "client build produced no app/dist/index.html"
# Brotli and gzip copies of the GLBs, scripts and styles; serve.mjs sends them to clients that accept them.
log "precompressing the client (brotli, gzip)"
"$NODE_BIN" "$CHECKOUT/scripts/deploy/precompress.mjs" "$CHECKOUT/app/dist" | tail -n 1

# ---------- database ----------
psql_demo() { psql -h "$PG_HOST" -d "$DB_NAME" -X -q -v ON_ERROR_STOP=1 "$@"; }

if [[ "$(psql -h "$PG_HOST" -d postgres -X -Atqc "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'")" != "1" ]]; then
  log "creating database $DB_NAME"
  createdb -h "$PG_HOST" "$DB_NAME"
fi
HAS_LEDGER="$(psql_demo -Atc "SELECT to_regclass('public.nervix_deploy_migrations') IS NOT NULL")"
HAS_USERS="$(psql_demo -Atc "SELECT to_regclass('public.users') IS NOT NULL")"
if [[ "$HAS_LEDGER" != "t" && "$HAS_USERS" == "t" ]]; then
  die "$DB_NAME has a schema but no deploy ledger; recreate it with 'rollback.sh --drop-db' first"
fi
psql_demo -c "CREATE TABLE IF NOT EXISTS nervix_deploy_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
APPLIED=0
for file in "$CHECKOUT"/server/db/migrations/*.sql; do
  name="$(basename "$file")"
  [[ "$name" =~ ^[0-9]{3}_[a-z0-9_]+\.sql$ ]] || die "unexpected migration file name: $name"
  [[ "$(psql_demo -Atc "SELECT 1 FROM nervix_deploy_migrations WHERE filename = '${name}'")" == "1" ]] && continue
  log "migration $name"
  # One psql run: the ledger row is written right after the file's own COMMIT, and not at all if it fails.
  # If an install is killed in between, the next run stops on "already exists"; see DEPLOY.md (Troubleshooting).
  psql_demo -f "$file" -c "INSERT INTO nervix_deploy_migrations (filename) VALUES ('${name}')"
  APPLIED=$((APPLIED + 1))
done
log "migrations up to date ($APPLIED applied now)"

# The seed gets a clean environment: no keys, no NODE_ENV=test from this shell.
(cd "$CHECKOUT/server" && env -i PATH="$PATH" HOME="$HOME" USER="$USER" DATABASE_URL="$DATABASE_URL" "$NODE_BIN" seed/public-demo.mjs)

# ---------- launchd agents ----------
mkdir -p "$LOG_DIR" "$AGENTS_DIR"
chmod 700 "$LOG_DIR"
RENDER_DIR="$(mktemp -d)"
trap 'rm -rf "$RENDER_DIR"' EXIT

render() {
  sed -e "s|@NODE@|${NODE_BIN}|g" -e "s|@CHECKOUT@|${CHECKOUT}|g" -e "s|@LOG_DIR@|${LOG_DIR}|g" \
      -e "s|@API_PORT@|${API_PORT}|g" -e "s|@WEB_PORT@|${WEB_PORT}|g" -e "s|@DATABASE_URL@|${DATABASE_URL}|g" \
      -e "s|@PUBLIC_ORIGIN@|${PUBLIC_ORIGIN}|g" -e "s|@USER@|${USER}|g" -e "s|@HOME@|${HOME}|g" "$1" > "$2"
  ! grep -q '@[A-Z_]*@' "$2" || die "unrendered placeholder in $2"
  plutil -lint -s "$2" || die "invalid plist rendered from $1"
}
for label in "${LABELS[@]}"; do
  render "$CHECKOUT/scripts/deploy/launchd/${label}.plist.template" "$RENDER_DIR/${label}.plist"
done

listener_pids() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null || true; }

for label in "${LABELS[@]}"; do
  if launchctl print "$DOMAIN/$label" >/dev/null 2>&1; then
    log "stopping running $label"
    launchctl bootout "$DOMAIN/$label" || true
  fi
done
for port in "$API_PORT" "$WEB_PORT"; do
  for _ in $(seq "$PORT_WAIT_TRIES"); do
    [[ -z "$(listener_pids "$port")" ]] && break
    sleep 0.5
  done
  [[ -z "$(listener_pids "$port")" ]] || die "port $port is used by another process (pid $(listener_pids "$port" | tr '\n' ' ')); not touching it"
done
for label in "${LABELS[@]}"; do
  install -m 644 "$RENDER_DIR/${label}.plist" "$AGENTS_DIR/${label}.plist"
  launchctl bootstrap "$DOMAIN" "$AGENTS_DIR/${label}.plist"
  log "started $label"
done

# ---------- health check ----------
stop_all() { for label in "${LABELS[@]}"; do launchctl bootout "$DOMAIN/$label" >/dev/null 2>&1 || true; done; }
# A failed deploy must not come back at the next login (RunAtLoad/KeepAlive), so its plists go too.
remove_agents() { stop_all; for label in "${LABELS[@]}"; do rm -f "$AGENTS_DIR/${label}.plist"; done; }
fail_health() { remove_agents; die "$1 (agents stopped and their plists removed; see $LOG_DIR)"; }

up=0
for _ in $(seq "$HEALTH_TRIES"); do
  if curl -fsS "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1 && curl -fsS "http://127.0.0.1:${WEB_PORT}/api/health" >/dev/null 2>&1; then up=1; break; fi
  sleep 1
done
(( up == 1 )) || fail_health "services did not become healthy"
curl -fsS "http://127.0.0.1:${WEB_PORT}/" | grep -q 'id="root"' || fail_health "web server does not serve the client"
ME="$(curl -fsS -H 'Cookie: nervix_session=sess_fixture_admin' "http://127.0.0.1:${WEB_PORT}/api/me")"
[[ "$ME" == *'"level":"signed_out"'* ]] || fail_health "a fixture session is accepted: public demo mode is not active"
ORDER_STATUS="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "http://127.0.0.1:${WEB_PORT}/api/orders")"
[[ "$ORDER_STATUS" == "403" ]] || fail_health "order creation is not disabled (HTTP $ORDER_STATUS)"
HOUSES="$(curl -fsS "http://127.0.0.1:${WEB_PORT}/api/world/houses")"
[[ "$HOUSES" == *'"propertyId"'* ]] || fail_health "the city has no houses (seed missing?)"
log "healthy: API 127.0.0.1:${API_PORT}, web 127.0.0.1:${WEB_PORT}; fixture sessions refused; orders disabled"

# ---------- funnel ----------
TS="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
FUNNEL_CMD=("$TS" funnel --bg "--https=${FUNNEL_PORT}" "http://127.0.0.1:${WEB_PORT}")
if (( FUNNEL == 1 )); then
  "${FUNNEL_CMD[@]}"
  log "funnel on: ${PUBLIC_ORIGIN}"
else
  log "funnel not changed. To publish: ${FUNNEL_CMD[*]}"
fi
log "logs: $LOG_DIR; rollback: $CHECKOUT/scripts/deploy/rollback.sh"
