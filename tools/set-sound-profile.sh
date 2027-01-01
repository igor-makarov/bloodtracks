#!/usr/bin/env bash
# Select the renderer in authored Blood source (a normal hot-reload edit).
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  legacy|extended) cp "examples/profiles/$1.blood" web/brackaday/profile.blood ;;
  *) echo 'Usage: tools/set-sound-profile.sh legacy|extended' >&2; exit 2 ;;
esac
