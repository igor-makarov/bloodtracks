#!/usr/bin/env bash
# Isolated native + browser integration example. No audio device or website changes.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R engine web tools licenses workspace.blood package.lock "$work"
cp examples/sound_sketch.blood "$work/web/brackaday/brackaday.blood"
cp examples/profiles/extended.blood "$work/web/brackaday/profile.blood"
cd "$work"
mkdir -p build dist
blood --frozen build demo.main --release -o build/bloodtracks
./build/bloodtracks render build/mix.wav
blood --frozen build demo.main --release --target wasm32-unknown-unknown --emit cdylib -o dist/engine.wasm
cp web/brackaday/assets/*.btv dist/
node tools/verify.mjs build/mix.wav
# Keep the validated example under the ignored build directory for future inspection.
mkdir -p "$root/build/sound-sketch"
cp build/mix.wav dist/engine.wasm "$root/build/sound-sketch/"
