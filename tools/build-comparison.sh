#!/usr/bin/env bash
# Compile a second profile from the same authored score without mutating it.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
work="$root/build/comparison-src"
mkdir -p "$work/web"
# Use a clean source snapshot (removed files must not linger in the next build).
rm -rf "$work/engine" "$work/web/brackaday"
cp -R engine "$work/"
cp -R web/brackaday "$work/web/"
cp workspace.blood package.lock "$work/"
cp examples/profiles/comparison.blood "$work/web/brackaday/profile.blood"
python3 tools/sound/stage.py "$work"
cd "$work"
# The browser comparison is required for every build. Native parity is
# checked in CI, but the watcher does not need to compile a second executable.
if [[ ${BLOODTRACKS_COMPARISON_NATIVE:-0} == 1 ]]; then
  blood --frozen build demo.main --release -o "$root/build/comparison-native"
fi
blood --frozen build demo.main --release --target wasm32-unknown-unknown --emit cdylib -o "$root/build/comparison-engine.wasm"
