#!/usr/bin/env bash
# Nervix World isolated demo: the pf anchor that keeps the demo ports on lo0. Root.
#
#   pf-anchor.sh load     load nervix-demo.pf.conf into anchor com.apple/nervix-world-demo,
#                         enable pf if it is off, then check (the demo-pf LaunchDaemon runs this)
#   pf-anchor.sh check    exit 0 only if pf is enabled, the main ruleset evaluates
#                         "com.apple/*" (macOS's /etc/pf.conf does) and the anchor holds the rules
#   pf-anchor.sh unload   flush the anchor's rules (pf itself is left as it is)
#
# A sub-anchor of com.apple needs no change to /etc/pf.conf. "pfctl -E" takes
# an enable reference that nothing releases, so pf stays on after an unload.
# Test seams: PFCTL (the pfctl to run), NERVIX_PF_RULES, NERVIX_ISO_FAKE_ROOT=1.
set -euo pipefail

readonly ANCHOR=com.apple/nervix-world-demo
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
readonly SCRIPT_DIR
readonly RULES="${NERVIX_PF_RULES:-$SCRIPT_DIR/nervix-demo.pf.conf}"
readonly PFCTL="${PFCTL:-/sbin/pfctl}"

die() { printf 'pf-anchor: error: %s\n' "$*" >&2; exit 1; }
log() { printf 'pf-anchor: %s\n' "$*"; }

[[ $# -eq 1 && "$1" =~ ^(load|check|unload)$ ]] || die "usage: pf-anchor.sh load|check|unload"
[[ "${NERVIX_ISO_FAKE_ROOT:-0}" == "1" || "$(id -u)" -eq 0 ]] || die "run as root (sudo)"
[[ -f "$RULES" ]] || die "rules not found: $RULES"

enabled() { "$PFCTL" -s info 2>/dev/null | grep -q '^Status: Enabled'; }
expected_rules() { "$PFCTL" -a "$ANCHOR" -n -v -f "$RULES" 2>/dev/null | grep -v '^$'; }
loaded_rules() { "$PFCTL" -a "$ANCHOR" -s rules 2>/dev/null | grep -v '^$' || true; }

check() {
  enabled || die "pf is not enabled"
  "$PFCTL" -s rules 2>/dev/null | grep -qF 'anchor "com.apple/*"' || die 'the main ruleset has no anchor "com.apple/*" (is /etc/pf.conf loaded?)'
  local want
  want="$(expected_rules)" || die "pfctl cannot parse $RULES"
  [[ -n "$want" && "$(loaded_rules)" == "$want" ]] || die "anchor $ANCHOR does not hold the rules of $RULES"
  log "anchor $ANCHOR loaded; pf enabled; demo ports blocked off lo0"
}

case "$1" in
  load)
    "$PFCTL" -a "$ANCHOR" -f "$RULES" 2>/dev/null || die "pfctl could not load $RULES into $ANCHOR"
    enabled || "$PFCTL" -E 2>/dev/null || die "pfctl -E failed"
    check
    ;;
  check) check ;;
  unload)
    "$PFCTL" -a "$ANCHOR" -F rules 2>/dev/null || die "pfctl could not flush $ANCHOR"
    log "anchor $ANCHOR flushed"
    ;;
esac
