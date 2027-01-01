#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build dist
blood --frozen build demo.main --release -o build/bloodtracks
if [[ "$(head -c 4 web/brackaday/assets/a2.btv 2>/dev/null || true)" == BTV3 ]]; then
  if ! python3 tools/voices.py; then
    [[ -n "${BLOODTRACKS_CORPUS:-}" ]] || exit 1
    python3 tools/voices.py --source "$BLOODTRACKS_CORPUS"
  fi
elif ! python3 tools/singers.py; then
  [[ -n "${BLOODTRACKS_SINGERS:-}" ]] || exit 1
  python3 tools/singers.py --source "$BLOODTRACKS_SINGERS"
fi
blood --frozen build demo.main --release --target wasm32-unknown-unknown --emit cdylib -o build/engine.wasm
if [[ ${BLOODTRACKS_BUILD_COMPARISON:-1} == 1 ]]; then
  ./tools/build-comparison.sh
fi
cp build/engine.wasm web/brackaday/assets/*.btv web/*.{woff2,mjs,css,svg} web/brackaday/roadster.svg licenses/*.txt dist/
python3 tools/release.py
