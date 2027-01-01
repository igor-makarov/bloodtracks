#!/usr/bin/env bash
# Rebuild the untouched Brackaday Take 19 with Blood 0.0.29, then compare
# its complete output against today's default build. No reference PCM in Git.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
ref=180a34f350f13c1cbff4b6a86342a704d5bba45e
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if ! git cat-file -e "$ref^{commit}"; then
  git fetch --no-tags origin "$ref"
fi
git archive "$ref" | tar -x -C "$work"
(
  cd "$work"
  mkdir -p build
  blood build demo.main --release -o build/native
  ./build/native render build/mix.wav
  blood build demo.main --release --target wasm32-unknown-unknown --emit cdylib -o build/engine.wasm
)
mkdir -p build
blood --frozen build demo.main --release -o build/bloodtracks
./build/bloodtracks render build/mix.wav
cmp "$work/build/mix.wav" build/mix.wav
blood --frozen build demo.main --release --target wasm32-unknown-unknown --emit cdylib -o build/engine.wasm
node tools/compare-output.mjs "$work/build/engine.wasm" build/engine.wasm 0
