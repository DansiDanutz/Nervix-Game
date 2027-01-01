#!/bin/sh
# Compile the game to web/nervix.wasm. Needs the Blood compiler (0.0.23) on PATH.
set -e
cd "$(dirname "$0")"
blood build nervix --target wasm32-unknown-unknown --emit cdylib --release -o web/nervix.wasm
