#!/usr/bin/env bash
# Nervix World isolated demo: copy a BUILT checkout into a new release directory.
#
#   stage-release.sh <built-checkout> <new-release-dir>
#
# The release holds only what the services run: app/dist, server/ (src, db,
# seed, prod node_modules, package.json), shared/ (contracts the server reads),
# scripts/deploy/serve.mjs and, at its root, the isolated runtime files
# (sandbox profiles incl. pg-init's, launcher, openssl.cnf, pg-init.sh, pf rules and pf-anchor.sh). Every symlink in it must resolve
# inside it: the sandbox lets the services read nothing else. Ownership and
# modes are the caller's job (install-isolated.sh makes it root-owned, read-only).
set -euo pipefail

die() { printf 'stage-release: error: %s\n' "$*" >&2; exit 1; }

[[ $# -eq 2 ]] || die "usage: stage-release.sh <built-checkout> <new-release-dir>"
[[ -d "$1" ]] || die "checkout not found: $1"
CHECKOUT="$(cd "$1" && pwd -P)"
DEST="$2"
[[ "$DEST" == /* ]] || die "release dir must be absolute: $DEST"
[[ ! -e "$DEST" ]] || die "release dir already exists: $DEST"

readonly RUNTIME_FILES=(nervix-demo.sb nervix-demo-pg.sb nervix-demo-pginit.sb openssl.cnf launcher.mjs pg-init.sh nervix-demo.pf.conf pf-anchor.sh)
readonly SERVER_DIRS=(src db seed node_modules)
for f in app/dist/index.html server/package.json server/src/index.mjs server/node_modules/pg/package.json \
  server/seed/public-demo.mjs shared/contracts scripts/deploy/serve.mjs; do
  [[ -e "$CHECKOUT/$f" ]] || die "checkout lacks $f (built? a revision with the isolated deploy?)"
done
for f in "${RUNTIME_FILES[@]}"; do
  [[ -f "$CHECKOUT/scripts/deploy/isolated/$f" ]] || die "checkout lacks scripts/deploy/isolated/$f"
done

mkdir -p "$DEST/app" "$DEST/server" "$DEST/scripts/deploy"
DEST="$(cd "$DEST" && pwd -P)"
# cp -R copies symlinks as symlinks (pnpm's node_modules layout is relative links).
cp -R "$CHECKOUT/app/dist" "$DEST/app/dist"
for d in "${SERVER_DIRS[@]}"; do cp -R "$CHECKOUT/server/$d" "$DEST/server/$d"; done
cp "$CHECKOUT/server/package.json" "$DEST/server/package.json"
cp -R "$CHECKOUT/shared" "$DEST/shared"
cp "$CHECKOUT/scripts/deploy/serve.mjs" "$DEST/scripts/deploy/serve.mjs"
for f in "${RUNTIME_FILES[@]}"; do cp "$CHECKOUT/scripts/deploy/isolated/$f" "$DEST/$f"; done

while IFS= read -r -d '' link; do
  real="$(realpath "$link" 2>/dev/null)" || die "dangling symlink in release: ${link#"$DEST"/}"
  [[ "$real" == "$DEST"/* ]] || die "symlink leaves the release: ${link#"$DEST"/} -> $real"
done < <(find "$DEST" -type l -print0)

# safe.directory: root stages a checkout owned by the build user.
REV="$(git -c safe.directory="$CHECKOUT" -C "$CHECKOUT" rev-parse HEAD 2>/dev/null || echo unknown)"
printf 'revision=%s\nstaged=%s\n' "$REV" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$DEST/RELEASE"
printf 'stage-release: %s (%s)\n' "$DEST" "$REV"
