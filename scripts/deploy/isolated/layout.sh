#!/usr/bin/env bash
# Nervix World isolated demo: the directory layout. Root, idempotent.
#
#   sudo scripts/deploy/isolated/layout.sh
#
#   /usr/local/nervix-demo/            root:wheel 755
#     releases/                        root:wheel 755   (each release root-owned, read-only)
#     current -> releases/<sha>        (install-isolated.sh points it)
#     state/                           _nervixdemo 700  pgdata (initdb), pgsock, logs, runtime
#     env/                             root:_nervixdemo 750  api.env, web.env (640)
#     backup/                          root:wheel 700   saved LaunchAgent plists, old daemon plists
#
# Re-running resets owners and modes of these directories only (never of
# their contents). Test seams: NERVIX_DEMO_PREFIX, NERVIX_DEMO_USER,
# NERVIX_DEMO_GROUP, NERVIX_ROOT_USER, NERVIX_ROOT_GROUP, NERVIX_ISO_FAKE_ROOT=1.
set -euo pipefail

readonly PREFIX="${NERVIX_DEMO_PREFIX:-/usr/local/nervix-demo}"
readonly DEMO_USER="${NERVIX_DEMO_USER:-_nervixdemo}"
readonly DEMO_GROUP="${NERVIX_DEMO_GROUP:-_nervixdemo}"
readonly ROOT_USER="${NERVIX_ROOT_USER:-root}"
readonly ROOT_GROUP="${NERVIX_ROOT_GROUP:-wheel}"

die() { printf 'layout: error: %s\n' "$*" >&2; exit 1; }

[[ "${NERVIX_ISO_FAKE_ROOT:-0}" == "1" || "$(id -u)" -eq 0 ]] || die "run as root (sudo)"
[[ "$PREFIX" == /* && "$PREFIX" != *[[:space:]]* ]] || die "prefix must be an absolute path without spaces: $PREFIX"
id -u "$DEMO_USER" >/dev/null 2>&1 || die "user $DEMO_USER does not exist (run create-user.sh first)"
[[ ! -L "$PREFIX" ]] || die "$PREFIX is a symlink; refusing"

# dir <path> <owner:group> <mode>
dir() {
  [[ ! -L "$1" ]] || die "$1 is a symlink; refusing"
  mkdir -p "$1"
  chown "$2" "$1"
  chmod "$3" "$1"
}

dir "$PREFIX" "$ROOT_USER:$ROOT_GROUP" 755
dir "$PREFIX/releases" "$ROOT_USER:$ROOT_GROUP" 755
dir "$PREFIX/backup" "$ROOT_USER:$ROOT_GROUP" 700
dir "$PREFIX/env" "$ROOT_USER:$DEMO_GROUP" 750
dir "$PREFIX/state" "$DEMO_USER:$DEMO_GROUP" 700
for sub in pgsock logs runtime; do
  dir "$PREFIX/state/$sub" "$DEMO_USER:$DEMO_GROUP" 700
done
printf 'layout: %s ready\n' "$PREFIX"
