#!/usr/bin/env bash
# Two independent consumers. Neither needs the site, its score or its assets.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
work=$(mktemp -d "$PWD/build/adapter.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
python3 tools/sound/stage.py --library "$work"
mkdir "$work/probe" "$work/streamprobe"
cp tools/sound/fixture.blood web/brackaday/{browser,realtime_abi}.blood "$work/probe/"
cp tools/sound/stream_fixture.blood "$work/streamprobe/"
cat > "$work/probe/package.blood" <<'PACKAGE'
Package {
    name: "demo"
    entry: "demo.main"
    deps: [Dep { name: "bloodtracks" }, Dep { name: "sounds" }]
    caps: []
    ffi: Ffi { symbols: ["bt_*"] }
}
PACKAGE
cat > "$work/streamprobe/package.blood" <<'PACKAGE'
Package {
    name: "streamprobe"
    entry: "streamprobe.main"
    deps: [Dep { name: "sounds" }]
    caps: []
    ffi: Ffi { symbols: ["bt_*"] }
}
PACKAGE
sed -i.bak 's/"engine"\]/"engine", "probe", "streamprobe"]/' "$work/workspace.blood"
build_probe(){
    local out="$PWD/build/$2.wasm"
    (cd "$work" && blood --frozen build "$1.main" --release --target wasm32-unknown-unknown --emit cdylib -o "$out")
}
build_probe demo adapter
build_probe streamprobe direct
node tools/bench-adapter.mjs build/adapter.wasm build/direct.wasm "$@"
mkdir "$work/assets"
node tools/prepare-realtime.mjs build/adapter.wasm "$work/assets"
RT_MODULE=build/adapter.wasm RT_DIR="$work/assets" node tools/verify-stream.mjs build/adapter.wasm
