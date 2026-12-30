#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build dist
blood build --release -o build/bloodtracks
blood build --release --target wasm32-unknown-unknown --emit cdylib -o dist/engine.wasm
cp web/* dist/
cp licenses/*.txt dist/
# Plain text for the read-only source lens. Never used as runtime configuration.
for file in src/*.blood; do
  cp "$file" "dist/$(basename "$file").txt"
done
