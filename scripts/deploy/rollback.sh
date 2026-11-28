#!/usr/bin/env bash
# Nervix World public demo rollback: one command takes the demo offline.
#
#   scripts/deploy/rollback.sh [--drop-db]
#
# Turns off Tailscale Funnel on port 10000 only (other funnel/serve routes are
# untouched), stops and removes the two com.nervix.world.demo-* launch agents,
# and with --drop-db drops the nervix_world_demo database. Logs are kept.
# Idempotent: anything already gone is skipped.
set -euo pipefail

readonly FUNNEL_PORT=10000
readonly DB_NAME=nervix_world_demo
readonly PG_HOST=/tmp
readonly LABELS=(com.nervix.world.demo-api com.nervix.world.demo-web)
readonly AGENTS_DIR="${HOME}/Library/LaunchAgents"
UID_NUM="$(id -u)"
readonly UID_NUM
readonly DOMAIN="gui/${UID_NUM}"

log() { printf 'rollback: %s\n' "$*"; }

DROP_DB=0
for arg in "$@"; do
  case "$arg" in
    --drop-db) DROP_DB=1 ;;
    *) printf 'usage: rollback.sh [--drop-db]\n' >&2; exit 2 ;;
  esac
done

TS="$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)"
if [[ -x "$TS" ]]; then
  if "$TS" funnel "--https=${FUNNEL_PORT}" off; then
    log "funnel off on port ${FUNNEL_PORT}"
  else
    log "funnel on port ${FUNNEL_PORT} was not on (or tailscale refused); other routes untouched"
  fi
else
  log "tailscale not found; funnel not changed"
fi

for label in "${LABELS[@]}"; do
  if launchctl print "$DOMAIN/$label" >/dev/null 2>&1; then
    launchctl bootout "$DOMAIN/$label" || true
    log "stopped $label"
  fi
  if [[ -f "$AGENTS_DIR/${label}.plist" ]]; then
    rm -f "$AGENTS_DIR/${label}.plist"
    log "removed $AGENTS_DIR/${label}.plist"
  fi
done

if (( DROP_DB == 1 )); then
  dropdb -h "$PG_HOST" --if-exists --force "$DB_NAME"
  log "dropped database $DB_NAME"
fi
log "done"
