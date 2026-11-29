#!/usr/bin/env bash
# Nervix World public demo, isolated: go back to the user LaunchAgents. Root.
#
#   sudo scripts/deploy/isolated/rollback-isolated.sh [--restore-data] [--no-migrate]
#
# 1. Boots out com.nervix.world.demo-web and demo-api (system domain).
# 2. --restore-data only: brings the demo's DATA back into the shared cluster
#    with restore-data.sh. The demo database is untrusted (its API is
#    superuser of its own cluster), so the schema is rebuilt from the current
#    release's migrations (root-owned), only table and sequence data come
#    from the demo, and they are loaded as the NOSUPERUSER role
#    nervix_demo_restore, never as davidai. The shared copy from before is
#    KEPT, renamed nervix_world_demo_before_<stamp>. Without --restore-data,
#    everything written since the migration stays in
#    /usr/local/nervix-demo/state/pgdata, and the LaunchAgents see the shared
#    database as it was at migration time.
# 3. Boots out com.nervix.world.demo-pg and demo-pf, flushes the pf anchor
#    (pf itself stays as it is) and moves the four daemon plists out of
#    /Library/LaunchDaemons into backup/daemons-<stamp>/ (nothing starts at boot).
# 4. Puts the LaunchAgent plists from backup/launchagents/ back into the
#    owner's ~/Library/LaunchAgents and bootstraps them into gui/<uid>, even
#    when another process still holds port 28810 or 28811 (checked at the end
#    of step 3, after the owner's own agents are booted out, so a re-run is not
#    blocked by the agents' own listeners): the script then fails right after
#    the bootstrap, naming the
#    pid, without migrations or a health check. Otherwise, unless
#    --no-migrate, it applies any pending migrations of the deploy
#    checkout (the agents run its current code, as install.sh would) to the
#    SHARED demo database as the owner: a write to the shared cluster. A
#    failing migration is reported as a warning and never keeps the agents
#    down. Last, health-checks the same ports. Funnel is not touched.
#    install-isolated.sh's first-install recovery passes --no-migrate (the
#    migration that failed there would fail here too).
# Leaves /usr/local/nervix-demo and the _nervixdemo account in place (a later
# install-isolated.sh reuses them). Idempotent.
set -euo pipefail

export ISO_SCRIPT=rollback-isolated
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
readonly SCRIPT_DIR
# shellcheck source=scripts/deploy/isolated/config.sh
source "$SCRIPT_DIR/config.sh"
deploy_log() { iso_log "$@"; }
deploy_fail() { iso_die "$@"; }
# shellcheck source=scripts/deploy/lib.sh
source "$SCRIPT_DIR/../lib.sh"

RESTORE_DATA=0
MIGRATE=1
for arg in "$@"; do
  case "$arg" in
    --restore-data) RESTORE_DATA=1 ;;
    --no-migrate) MIGRATE=0 ;;
    *) iso_die "usage: rollback-isolated.sh [--restore-data] [--no-migrate]" ;;
  esac
done
[[ "$(id -u)" -eq 0 ]] || iso_die "run as root (sudo)"
[[ -d "$ISO_AGENT_BACKUP" ]] || iso_die "no LaunchAgent backup in $ISO_AGENT_BACKUP; nothing to roll back to"
cd /

# The owner of the LaunchAgents: the user who owns the backed-up plists.
OWNER="$(stat -f %Su "$ISO_AGENT_BACKUP/$ISO_API_LABEL.plist")"
OWNER_UID="$(id -u "$OWNER")"
OWNER_HOME="$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{print $2}')"
readonly OWNER OWNER_UID OWNER_HOME
readonly OWNER_DOMAIN="gui/$OWNER_UID"
readonly AGENTS_DIR="$OWNER_HOME/Library/LaunchAgents"
STAMP="$(date +%Y%m%d%H%M%S)"
readonly STAMP
as_owner() { sudo -u "$OWNER" -H -- env -i PATH="$ISO_SAFE_PATH" HOME="$OWNER_HOME" USER="$OWNER" "$@"; }
shared_psql() { as_owner "$ISO_PG_BINDIR/psql" -h "$ISO_SHARED_PG_HOST" -p "$ISO_SHARED_PG_PORT" "$@"; }

# ---------- 1. stop the isolated services ----------
iso_bootout "system/$ISO_WEB_LABEL"
iso_bootout "system/$ISO_API_LABEL"

# ---------- 2. optional reverse copy ----------
if (( RESTORE_DATA == 1 )); then
  iso_loaded "system/$ISO_PG_LABEL" || iso_die "--restore-data needs $ISO_PG_LABEL running (it is not); start it with: launchctl bootstrap system $ISO_DAEMON_DIR/$ISO_PG_LABEL.plist"
  # The schema comes from the release the demo runs (root-owned, so the demo cannot have changed it).
  RESTORE_RELEASE="$(cd "$ISO_CURRENT" && pwd -P)"
  [[ "$(stat -f %u "$RESTORE_RELEASE/server/db/migrations")" == "0" ]] || iso_die "$RESTORE_RELEASE/server/db/migrations is not root-owned; refusing to trust it"
  iso_log "restoring the demo's data (not its schema) into the shared $ISO_DB_NAME as $ISO_RESTORE_ROLE"
  "$SCRIPT_DIR/restore-data.sh" --pg-bindir "$ISO_PG_BINDIR" --migrations-from "$RESTORE_RELEASE" \
    --src-host "$ISO_PG_SOCKET_DIR" --src-port "$ISO_PG_PORT" --src-db "$ISO_DB_NAME" --src-user "$ISO_DEMO_USER" \
    --dst-host "$ISO_SHARED_PG_HOST" --dst-port "$ISO_SHARED_PG_PORT" --dst-db "$ISO_DB_NAME" --dst-user "$OWNER" \
    --dst-admin-role "$OWNER" --restore-role "$ISO_RESTORE_ROLE"
fi

# ---------- 3. demo cluster off, daemons removed ----------
iso_bootout "system/$ISO_PG_LABEL"
iso_bootout "system/$ISO_PF_LABEL"
"$SCRIPT_DIR/pf-anchor.sh" unload || iso_log "warning: could not flush the pf anchor (harmless: it only blocks the demo ports off lo0)"
DAEMON_BACKUP="$ISO_BACKUP/daemons-$STAMP"
for label in "$ISO_WEB_LABEL" "$ISO_API_LABEL" "$ISO_PG_LABEL" "$ISO_PF_LABEL"; do
  if [[ -f "$ISO_DAEMON_DIR/$label.plist" ]]; then
    mkdir -p "$DAEMON_BACKUP"
    mv "$ISO_DAEMON_DIR/$label.plist" "$DAEMON_BACKUP/"
    iso_log "moved $label.plist to $DAEMON_BACKUP"
  fi
done
# The owner's agents (KeepAlive) are stopped first: on a re-run they hold the
# ports themselves, and only another process may count as busy. A busy port is
# reported only after step 4: the agents always come back first.
for label in "${ISO_AGENT_LABELS[@]}"; do iso_bootout "$OWNER_DOMAIN/$label"; done
PORTS_FREE=1
iso_wait_ports_free "$ISO_API_PORT" "$ISO_WEB_PORT" || PORTS_FREE=0

# ---------- 4. LaunchAgents back ----------
mkdir -p "$AGENTS_DIR"
for label in "${ISO_AGENT_LABELS[@]}"; do
  [[ -f "$ISO_AGENT_BACKUP/$label.plist" ]] || iso_die "backup lacks $label.plist"
  install -o "$OWNER" -g staff -m 644 "$ISO_AGENT_BACKUP/$label.plist" "$AGENTS_DIR/$label.plist"
done
BOOTED=1
for label in "${ISO_AGENT_LABELS[@]}"; do
  iso_bootout "$OWNER_DOMAIN/$label"
  if launchctl bootstrap "$OWNER_DOMAIN" "$AGENTS_DIR/$label.plist"; then
    iso_log "started $label in $OWNER_DOMAIN"
  else
    BOOTED=0
    iso_log "could not bootstrap $label into $OWNER_DOMAIN (is $OWNER logged in?); it starts at the next login"
  fi
done
if (( PORTS_FREE == 0 )); then
  STARTED="and bootstrapped"
  (( BOOTED == 1 )) || STARTED="(bootstrap failed; they start at the next login)"
  iso_die "LaunchAgents restored $STARTED, but the demo ports were still taken by another process before they started (pid above); no migrations, no health check; stop that process, then re-run this script"
fi
# The agents run the deploy checkout (the api agent's WorkingDirectory is <checkout>/server).
migrate_shared() {
  local checkout
  checkout="$(dirname "$(plutil -extract WorkingDirectory raw -o - "$AGENTS_DIR/$ISO_API_LABEL.plist")")"
  if [[ ! -d "$checkout/server/db/migrations" ]]; then
    iso_log "warning: $checkout/server/db/migrations not found; shared schema not checked"
    return 0
  fi
  deploy_apply_migrations "$checkout" shared_psql -d "$ISO_DB_NAME"
}
if (( MIGRATE == 1 )); then
  # In a subshell with errexit on (an || would turn it off inside): deploy_fail ends only the subshell.
  set +e
  (set -e; migrate_shared)
  MIGRATED=$?
  set -e
  (( MIGRATED == 0 )) || iso_log "warning: the shared-cluster migrations failed (exit $MIGRATED); the LaunchAgents run without them; fix the migration in the checkout and re-run this script"
else
  iso_log "--no-migrate: no migrations applied to the shared cluster"
fi
if (( BOOTED == 1 )); then
  deploy_health_check "$ISO_API_PORT" "$ISO_WEB_PORT" "$ISO_HEALTH_TRIES" || iso_die "LaunchAgents restored but unhealthy; see $OWNER_HOME/Library/Logs/nervix-world-demo"
fi
cat <<EOF
rollback-isolated: done
  services  LaunchAgents $ISO_API_LABEL, $ISO_WEB_LABEL in $OWNER_DOMAIN (user $OWNER)
  database  shared cluster $ISO_SHARED_PG_HOST:$ISO_SHARED_PG_PORT/$ISO_DB_NAME$( ((RESTORE_DATA == 1)) && printf ' (restored from the demo cluster)')
  kept      $ISO_STATE/pgdata (demo cluster data), ${DAEMON_BACKUP} (daemon plists), account $ISO_DEMO_USER
EOF
