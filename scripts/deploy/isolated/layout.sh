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
# their contents). Root touches only directories whose parent is root-owned
# (so nothing can swap them for a symlink); it never follows a link (-h) and
# refuses anything that is not a plain directory. state/pgsock, state/logs and
# state/runtime live in the demo-owned state/, so they are created and
# chmod-ed AS the demo user: a symlink planted there can only ever point the
# demo's own privileges somewhere. Test seams: NERVIX_DEMO_PREFIX,
# NERVIX_DEMO_USER, NERVIX_DEMO_GROUP, NERVIX_ROOT_USER, NERVIX_ROOT_GROUP,
# NERVIX_ISO_FAKE_ROOT=1.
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

cd /

plain_dir() { [[ -d "$1" && ! -L "$1" ]] || die "$1 is not a plain directory; refusing"; }

# dir <path> <owner:group> <mode>: root, for paths whose parent is root-owned.
dir() {
  [[ ! -L "$1" ]] || die "$1 is a symlink; refusing"
  [[ -e "$1" ]] || mkdir -m 700 "$1"
  plain_dir "$1"
  chown -h "$2" "$1"
  chmod -h "$3" "$1"
}

# As the demo user (sudo -u), or directly when that is who we are (tests).
as_demo() { if [[ "$DEMO_USER" == "$(id -un)" ]]; then "$@"; else sudo -u "$DEMO_USER" -- "$@"; fi; }

# demo_dir <path>: inside the demo-owned state/, created and chmod-ed as the demo user.
demo_dir() {
  [[ -L "$1" || -e "$1" ]] || as_demo /bin/mkdir -m 700 "$1" 2>/dev/null || true
  plain_dir "$1"
  as_demo /bin/chmod -h 700 "$1"
}

dir "$PREFIX" "$ROOT_USER:$ROOT_GROUP" 755
dir "$PREFIX/releases" "$ROOT_USER:$ROOT_GROUP" 755
dir "$PREFIX/backup" "$ROOT_USER:$ROOT_GROUP" 700
dir "$PREFIX/env" "$ROOT_USER:$DEMO_GROUP" 750
dir "$PREFIX/state" "$DEMO_USER:$DEMO_GROUP" 700
for sub in pgsock logs runtime; do
  demo_dir "$PREFIX/state/$sub"
done
printf 'layout: %s ready\n' "$PREFIX"
