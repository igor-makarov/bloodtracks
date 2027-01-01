#!/usr/bin/env bash
# Run the full upstream tool suite at exactly the same commit as the engine dependency.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
rev=$(python3 - <<'PY'
import pathlib,re
text=pathlib.Path('package.lock').read_text()
m=re.search(r'name: "sounds"\s+url: "https://github.com/anomalyco/blood-sound.git"\s+version: "[^"]+"\s+commit: "([a-f0-9]{40})"',text)
if not m: raise SystemExit('blood-sound missing from package.lock')
print(m[1])
PY
)
checkout="$root/build/blood-sound-$rev"
if [[ ! -d "$checkout/.git" ]]; then
  mkdir -p "$root/build"
  tmp=$(mktemp -d "$root/build/sound-fetch.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  git -C "$tmp" init -q
  git -C "$tmp" fetch -q --depth=1 https://github.com/anomalyco/blood-sound.git "$rev"
  git -C "$tmp" checkout -q --detach FETCH_HEAD
  [[ $(git -C "$tmp" rev-parse HEAD) == "$rev" ]]
  mv "$tmp" "$checkout"
  trap - EXIT
fi
[[ $(git -C "$checkout" rev-parse HEAD) == "$rev" ]] || { echo 'Unexpected upstream revision' >&2; exit 1; }
# The native upstream CLI uses its own cwd. Pass absolute paths for input/output files.
exec "$checkout/scripts/sounds" "$@"
