#!/usr/bin/env bash
# Requires the current dist/ served on localhost:8776 and Playwright.
set -euo pipefail
cd "$(dirname "$0")/.."
other=$(mktemp -d)
trap 'rm -rf "$other"' EXIT
cp -R src assets licenses tools web package.blood "$other"
(
  cd "$other"
  python3 - <<'PY'
from pathlib import Path
p = Path('src/brackaday.blood')
lines = p.read_text().replace('Brackaday!', 'Second take').replace('bpm: 108','bpm: 120').splitlines()
a = next(i for i,s in enumerate(lines) if 'let lead = s.track' in s)
b = next(i for i,s in enumerate(lines) if 'let mob = s.track' in s)
lines[a],lines[b] = lines[b],lines[a]
p.write_text('\n'.join(lines)+'\n')
PY
  ./tools/build.sh
)
node tools/live.cjs "$other/dist"
