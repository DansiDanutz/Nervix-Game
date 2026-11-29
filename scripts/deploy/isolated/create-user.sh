#!/usr/bin/env bash
# Nervix World isolated demo: the hidden role account the demo runs as. Root, idempotent.
#
#   sudo scripts/deploy/isolated/create-user.sh
#
# Creates group and user _nervixdemo with one free id in 200-400 (the same
# number for both, checked against every user and group id in dscl first),
# no login shell (/usr/bin/false), home /var/empty, no password, hidden.
# It deletes the record's AuthenticationAuthority (sysadminctl -addUser
# without -password can leave a ShadowHash one, which Password '*' does not
# remove), and checks: no AuthenticationAuthority, Password '*', IsHidden 1,
# not in admin/staff/wheel nor in com.apple.access_ssh/_screensharing.
# It tries "sysadminctl -addUser ... -roleAccount" and falls back to dscl
# when sysadminctl refuses. When the account already exists, it only checks
# it: a re-run changes nothing. It never adds the account to any group.
#
# Test seams: DSCL, SYSADMINCTL, DSEDITGROUP name the tools, and
# NERVIX_ISO_FAKE_ROOT=1 skips the root check (create-user.test.mjs only).
set -euo pipefail

readonly ACCOUNT="${NERVIX_DEMO_USER:-_nervixdemo}"
readonly FULL_NAME="Nervix World demo"
readonly SHELL_PATH=/usr/bin/false
readonly HOME_PATH=/var/empty
readonly ID_MIN=200
readonly ID_MAX=400
readonly FORBIDDEN_GROUPS=(admin staff wheel com.apple.access_ssh com.apple.access_screensharing)
DSCL="${DSCL:-/usr/bin/dscl}"
SYSADMINCTL="${SYSADMINCTL:-/usr/sbin/sysadminctl}"
DSEDITGROUP="${DSEDITGROUP:-/usr/sbin/dseditgroup}"

die() { printf 'create-user: error: %s\n' "$*" >&2; exit 1; }
log() { printf 'create-user: %s\n' "$*"; }

[[ "${NERVIX_ISO_FAKE_ROOT:-0}" == "1" || "$(id -u)" -eq 0 ]] || die "run as root (sudo)"
[[ "$ACCOUNT" =~ ^_[a-z][a-z0-9]*$ ]] || die "role account names start with _: $ACCOUNT"

# The value of one attribute of a dscl record, or nothing (also when the attribute is absent).
attr() { { "$DSCL" . -read "$1" "$2" 2>/dev/null || true; } | awk -v k="$2:" '$1 == k { $1 = ""; sub(/^ /, ""); print; exit }'; }
exists() { "$DSCL" . -read "$1" RecordName >/dev/null 2>&1; }

# Smallest id in [ID_MIN, ID_MAX] used by no user (UniqueID) and no group (PrimaryGroupID).
pick_free_id() {
  local used
  used="$( { "$DSCL" . -list /Users UniqueID; "$DSCL" . -list /Groups PrimaryGroupID; } | awk '{ print $NF }' | sort -un)"
  for ((id = ID_MIN; id <= ID_MAX; id++)); do
    grep -qx "$id" <<< "$used" || { printf '%s\n' "$id"; return 0; }
  done
  return 1
}

verify_account() {
  local uid gid shell home group_gid password hidden problems=()
  uid="$(attr "/Users/$ACCOUNT" UniqueID)"
  gid="$(attr "/Users/$ACCOUNT" PrimaryGroupID)"
  shell="$(attr "/Users/$ACCOUNT" UserShell)"
  home="$(attr "/Users/$ACCOUNT" NFSHomeDirectory)"
  group_gid="$(attr "/Groups/$ACCOUNT" PrimaryGroupID)"
  password="$(attr "/Users/$ACCOUNT" Password)"
  hidden="$(attr "/Users/$ACCOUNT" IsHidden)"
  if ! [[ "$uid" =~ ^[0-9]+$ ]] || (( uid < ID_MIN || uid > ID_MAX )); then problems+=("UniqueID $uid is not in $ID_MIN-$ID_MAX"); fi
  [[ -n "$group_gid" && "$gid" == "$group_gid" ]] || problems+=("PrimaryGroupID $gid is not group $ACCOUNT ($group_gid)")
  [[ "$shell" == "$SHELL_PATH" ]] || problems+=("UserShell is $shell, not $SHELL_PATH")
  [[ "$home" == "$HOME_PATH" ]] || problems+=("NFSHomeDirectory is $home, not $HOME_PATH")
  [[ -z "$(attr "/Users/$ACCOUNT" AuthenticationAuthority)" ]] || problems+=("has an AuthenticationAuthority (a password hash may be usable)")
  [[ "$password" == "*" ]] || problems+=("Password is not *")
  [[ "$hidden" == "1" ]] || problems+=("IsHidden is not 1")
  for g in "${FORBIDDEN_GROUPS[@]}"; do
    if "$DSEDITGROUP" -o checkmember -m "$ACCOUNT" "$g" >/dev/null 2>&1; then problems+=("member of $g"); fi
  done
  if (( ${#problems[@]} > 0 )); then
    printf 'create-user: %s exists but:\n' "$ACCOUNT" >&2
    printf '  - %s\n' "${problems[@]}" >&2
    die "fix or remove $ACCOUNT by hand; not changing an existing account"
  fi
  log "$ACCOUNT ok (uid $uid, gid $gid, shell $shell, home $home)"
}

if exists "/Users/$ACCOUNT"; then
  verify_account
  exit 0
fi

if exists "/Groups/$ACCOUNT"; then
  ID="$(attr "/Groups/$ACCOUNT" PrimaryGroupID)"
  if ! [[ "$ID" =~ ^[0-9]+$ ]] || (( ID < ID_MIN || ID > ID_MAX )); then die "group $ACCOUNT exists with gid $ID outside $ID_MIN-$ID_MAX"; fi
  [[ -z "$("$DSCL" . -search /Users UniqueID "$ID" 2>/dev/null)" ]] || die "id $ID of group $ACCOUNT is taken by a user"
else
  ID="$(pick_free_id)" || die "no free id in $ID_MIN-$ID_MAX"
  log "creating group $ACCOUNT (gid $ID)"
  "$DSCL" . -create "/Groups/$ACCOUNT"
  "$DSCL" . -create "/Groups/$ACCOUNT" PrimaryGroupID "$ID"
  "$DSCL" . -create "/Groups/$ACCOUNT" RealName "$FULL_NAME"
  "$DSCL" . -create "/Groups/$ACCOUNT" Password '*'
fi

log "creating user $ACCOUNT (uid $ID)"
if "$SYSADMINCTL" -addUser "$ACCOUNT" -fullName "$FULL_NAME" -UID "$ID" -GID "$ID" \
     -shell "$SHELL_PATH" -home "$HOME_PATH" -roleAccount >/dev/null 2>&1 && exists "/Users/$ACCOUNT"; then
  log "created with sysadminctl -roleAccount"
else
  log "sysadminctl refused; creating with dscl"
  "$DSCL" . -create "/Users/$ACCOUNT"
  "$DSCL" . -create "/Users/$ACCOUNT" UniqueID "$ID"
fi
# Same attributes either way (sysadminctl may pick its own shell/home/group).
"$DSCL" . -create "/Users/$ACCOUNT" PrimaryGroupID "$ID"
"$DSCL" . -create "/Users/$ACCOUNT" UserShell "$SHELL_PATH"
"$DSCL" . -create "/Users/$ACCOUNT" NFSHomeDirectory "$HOME_PATH"
"$DSCL" . -create "/Users/$ACCOUNT" RealName "$FULL_NAME"
"$DSCL" . -create "/Users/$ACCOUNT" Password '*'
"$DSCL" . -create "/Users/$ACCOUNT" IsHidden 1
# No authentication authority at all (absent already after the dscl fallback).
"$DSCL" . -delete "/Users/$ACCOUNT" AuthenticationAuthority >/dev/null 2>&1 || true
for g in admin staff com.apple.access_ssh com.apple.access_screensharing; do
  if "$DSEDITGROUP" -o checkmember -m "$ACCOUNT" "$g" >/dev/null 2>&1; then
    "$DSEDITGROUP" -o edit -d "$ACCOUNT" -t user "$g"
    log "removed $ACCOUNT from $g"
  fi
done
verify_account
