#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build dist
blood build --release -o build/bloodtracks
if ! python3 tools/voices.py; then
  [[ -n "${BLOODTRACKS_CORPUS:-}" ]] || exit 1
  python3 tools/voices.py --source "$BLOODTRACKS_CORPUS"
fi
blood build --release --target wasm32-unknown-unknown --emit cdylib -o build/engine.wasm
cp build/engine.wasm assets/*.btv web/* licenses/*.txt dist/
for file in src/*.blood; do
  cp "$file" "dist/$(basename "$file").txt"
done
python3 tools/release.py
