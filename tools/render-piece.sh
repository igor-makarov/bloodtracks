#!/usr/bin/env bash
# Render a standalone sounds.Piece program with the exact same package pin.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
source=${1:-"$root/examples/tempo_piece.blood"}
output=${2:-"$root/build/tempo-piece.wav"}
source=$(python3 -c 'import pathlib,sys; print(pathlib.Path(sys.argv[1]).resolve(strict=True))' "$source")
output=$(python3 -c 'import pathlib,sys; print(pathlib.Path(sys.argv[1]).resolve())' "$output")
mkdir -p "$(dirname "$output")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$source" "$work/main.blood"
cp "$root/package.lock" "$work/package.lock"
python3 - "$root/engine/package.blood" "$work/package.blood" <<'PY'
import pathlib,sys
manifest=pathlib.Path(sys.argv[1]).read_text()
dep=next(line.strip() for line in manifest.splitlines() if 'Dep { name: "sounds", source:' in line)
pathlib.Path(sys.argv[2]).write_text('Package {\n    name: "piece_demo"\n    entry: "piece_demo.main"\n    caps: [.Fs, .Stdio, .Env]\n    deps: ['+dep+']\n}\n')
PY
cd "$work"
blood --frozen build piece_demo.main --release -o piece
./piece "$output"
