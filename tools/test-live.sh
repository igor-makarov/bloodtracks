#!/usr/bin/env bash
# Requires the current dist/ served on localhost:8776 and Playwright.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
other="$work/project"
trap 'rm -rf "$work"' EXIT
mkdir "$other"
cp -R engine licenses tools web workspace.blood package.lock "$other"
(
  cd "$other"
  python3 - <<'PY'
from pathlib import Path
import re
p = Path('web/brackaday/brackaday.blood')
text = p.read_text().replace('Brackaday!', 'Second take')
# Revoice the rally during playback. Only the Blood module and its source
# should need to travel when an existing word gets new pitches and spans.
text = text.replace('"4422049","2121216"', '"4422744","2122125"')
bpm = int(re.search(r'bpm: (\d+)',text)[1])
lines = text.replace(f'bpm: {bpm}', 'bpm: 120' if bpm!=120 else 'bpm: 128').splitlines()
a = next(i for i,s in enumerate(lines) if 'let lead = s.track' in s)
b = next(i for i,s in enumerate(lines) if 'let mob = s.track' in s)
lines[a],lines[b] = lines[b],lines[a]
p.write_text('\n'.join(lines)+'\n')
PY
  export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$work/.cache}"
  BLOODTRACKS_BUILD_COMPARISON=0 ./tools/build.sh
)
node tools/live.cjs "$other/dist"
node tools/landing.cjs "$other/dist"
