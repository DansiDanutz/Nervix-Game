# shellcheck shell=bash
# Nervix World public demo: steps shared by install.sh and isolated/install-isolated.sh.
# Source it (bash); it defines functions only and changes no shell options.
#
#   deploy_build <checkout>                   pnpm installs (server prod, app) and the client build
#   deploy_apply_migrations <checkout> <psql command...>
#                                             applies server/db/migrations/*.sql not yet in the ledger
#   deploy_health_check <api-port> <web-port> [tries]
#                                             public demo smoke checks; prints the failure, returns 1
#
# Every function reports through deploy_log / deploy_fail, which callers may
# redefine before sourcing (install.sh keeps its "install:" prefix).

if ! declare -F deploy_log >/dev/null; then deploy_log() { printf 'deploy: %s\n' "$*"; }; fi
if ! declare -F deploy_fail >/dev/null; then deploy_fail() { printf 'deploy: error: %s\n' "$*" >&2; exit 1; }; fi

readonly DEPLOY_MIGRATION_NAME_RE='^[0-9]{3}_[a-z0-9_]+\.sql$'
readonly DEPLOY_LEDGER_TABLE=nervix_deploy_migrations

deploy_build() {
  local checkout="$1"
  deploy_log "installing dependencies and building the client"
  (cd "$checkout/server" && CI=true pnpm install --frozen-lockfile --prod --silent) \
    || deploy_fail "server dependency install failed"
  (
    export CI=true
    cd "$checkout/app" && pnpm install --frozen-lockfile --silent
    # VITE_WS_URL unset: the client uses same-origin wss://<host>/presence.
    env -u VITE_WS_URL -u VITE_API_TARGET pnpm exec vite build --logLevel warn
  ) || deploy_fail "client build failed"
  [[ -f "$checkout/app/dist/index.html" ]] || deploy_fail "client build produced no app/dist/index.html"
  # Brotli and gzip copies of the GLBs, scripts and styles; serve.mjs sends them to clients that accept them.
  deploy_log "precompressing the client (brotli, gzip)"
  "${NODE_BIN:-node}" "$checkout/scripts/deploy/precompress.mjs" "$checkout/app/dist" | tail -n 1 \
    || deploy_fail "precompress failed"
}

# deploy_apply_migrations <checkout> <psql...>: the psql command (with its
# connection options) must point at the demo database. Prints how many ran.
deploy_apply_migrations() {
  local checkout="$1"; shift
  local -a psql_cmd=("$@" -X -q -v ON_ERROR_STOP=1)
  local has_ledger has_users file name applied=0
  has_ledger="$("${psql_cmd[@]}" -Atc "SELECT to_regclass('public.${DEPLOY_LEDGER_TABLE}') IS NOT NULL")" || deploy_fail "cannot reach the demo database"
  has_users="$("${psql_cmd[@]}" -Atc "SELECT to_regclass('public.users') IS NOT NULL")"
  if [[ "$has_ledger" != "t" && "$has_users" == "t" ]]; then
    deploy_fail "the demo database has a schema but no deploy ledger; recreate it with 'rollback.sh --drop-db' first"
  fi
  "${psql_cmd[@]}" -c "CREATE TABLE IF NOT EXISTS ${DEPLOY_LEDGER_TABLE} (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
  for file in "$checkout"/server/db/migrations/*.sql; do
    name="$(basename "$file")"
    [[ "$name" =~ $DEPLOY_MIGRATION_NAME_RE ]] || deploy_fail "unexpected migration file name: $name"
    [[ "$("${psql_cmd[@]}" -Atc "SELECT 1 FROM ${DEPLOY_LEDGER_TABLE} WHERE filename = '${name}'")" == "1" ]] && continue
    deploy_log "migration $name"
    # One psql run: the ledger row is written right after the file's own COMMIT, and not at all if it fails.
    # If an install is killed in between, the next run stops on "already exists"; see DEPLOY.md (Troubleshooting).
    # The file goes in on stdin, so a psql running as another user needs no access to the checkout.
    "${psql_cmd[@]}" -f - -c "INSERT INTO ${DEPLOY_LEDGER_TABLE} (filename) VALUES ('${name}')" < "$file" \
      || deploy_fail "migration $name failed"
    applied=$((applied + 1))
  done
  deploy_log "migrations up to date ($applied applied now)"
}

# Returns 0 when the demo answers like a public demo; else prints why and returns 1.
deploy_health_check() {
  local api_port="$1" web_port="$2" tries="${3:-30}" up=0 me order_status houses
  local web="http://127.0.0.1:${web_port}"
  for _ in $(seq "$tries"); do
    if curl -fsS "http://127.0.0.1:${api_port}/health" >/dev/null 2>&1 && curl -fsS "${web}/api/health" >/dev/null 2>&1; then up=1; break; fi
    sleep 1
  done
  (( up == 1 )) || { deploy_log "health: services did not become healthy"; return 1; }
  curl -fsS "${web}/" | grep -q 'id="root"' || { deploy_log "health: web server does not serve the client"; return 1; }
  me="$(curl -fsS -H 'Cookie: nervix_session=sess_fixture_admin' "${web}/api/me")"
  [[ "$me" == *'"level":"signed_out"'* ]] || { deploy_log "health: a fixture session is accepted: public demo mode is not active"; return 1; }
  order_status="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "${web}/api/orders")"
  [[ "$order_status" == "403" ]] || { deploy_log "health: order creation is not disabled (HTTP $order_status)"; return 1; }
  houses="$(curl -fsS "${web}/api/world/houses")"
  [[ "$houses" == *'"propertyId"'* ]] || { deploy_log "health: the city has no houses (seed missing?)"; return 1; }
  deploy_log "healthy: API 127.0.0.1:${api_port}, web 127.0.0.1:${web_port}; fixture sessions refused; orders disabled"
}
