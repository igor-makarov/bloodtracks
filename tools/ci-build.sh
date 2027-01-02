#!/usr/bin/env bash
# Clean, reproducible production build on a Linux x86-64 CI runner.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || { echo 'CI requires Linux x86-64' >&2; exit 1; }
version=0.0.29
sha256=9b79537d6096747979ea1d63d92a14aacd4a041ab8e1b4c6e8e74329ab421083
asset="blood-$version-linux-x86_64.tar.gz"
if ! grep -Fq "toolchain: \"$version\"" workspace.blood; then
  echo 'Update the CI compiler version and checksum to match workspace.blood.' >&2
  exit 1
fi
mkdir -p build
# A caller can supply the same toolchain (e.g. local testing); CI uses the official release.
if [[ -z ${BLOOD_BIN:-} ]]; then
  dir="$root/build/toolchain/blood-$version"
  mkdir -p "$dir"
  archive="$dir/$asset"
  if [[ ! -f "$archive" ]] || ! printf '%s  %s\n' "$sha256" "$archive" | sha256sum --check --status; then
    curl --fail --location --retry 3 --output "$archive.tmp" "https://github.com/anomalyco/blood/releases/download/v$version/$asset"
    printf '%s  %s\n' "$sha256" "$archive.tmp" | sha256sum --check
    mv "$archive.tmp" "$archive"
  fi
  tar -xzf "$archive" -C "$dir"
  BLOOD_BIN="$dir/blood"
fi
BLOOD_BIN=$(realpath "$BLOOD_BIN")
export PATH="$(dirname "$BLOOD_BIN"):$PATH"
[[ $(blood -V) == "blood $version "* ]] || { echo 'Wrong Blood compiler' >&2; exit 1; }

# Use LLVM 19 on both the Cloudflare build image and GitHub-hosted runners.
if [[ -z ${BLOOD_CC:-} || -z ${BLOOD_WASM_LD:-} ]]; then
  if ! command -v clang-19 >/dev/null || ! command -v wasm-ld-19 >/dev/null; then
    if [[ $(id -u) == 0 ]]; then
      apt-get update
      apt-get install -y --no-install-recommends clang-19 lld-19
    elif command -v sudo >/dev/null && sudo -n true; then
      sudo -n apt-get update
      sudo -n apt-get install -y --no-install-recommends clang-19 lld-19
    else
      # The Cloudflare image need not grant root. Use APT's signed indexes and
      # install only the required packages into an isolated build directory.
      llvm="$root/build/toolchain/llvm-19"
      aptroot="$llvm/apt"
      mkdir -p "$aptroot/lists/partial" "$aptroot/archives/partial" "$llvm/root"
      opts=(-o "Dir::State::Lists=$aptroot/lists" -o "Dir::Cache::Archives=$aptroot/archives" -o "Dir::Cache::pkgcache=$aptroot/pkgcache.bin" -o "Dir::Cache::srcpkgcache=$aptroot/srcpkgcache.bin" -o Debug::NoLocking=1 -o "APT::Sandbox::User=$(id -un)")
      apt-get "${opts[@]}" update
      apt-get "${opts[@]}" install --download-only -y --no-install-recommends clang-19 lld-19
      for deb in "$aptroot/archives/"*.deb; do dpkg-deb -x "$deb" "$llvm/root"; done
      export PATH="$llvm/root/usr/lib/llvm-19/bin:$PATH"
      export LD_LIBRARY_PATH="$llvm/root/usr/lib/x86_64-linux-gnu:$llvm/root/usr/lib/llvm-19/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
      if [[ -x "$llvm/root/usr/lib/llvm-19/bin/clang" ]]; then BLOOD_CC="$llvm/root/usr/lib/llvm-19/bin/clang"; fi
      if [[ -x "$llvm/root/usr/lib/llvm-19/bin/wasm-ld" ]]; then BLOOD_WASM_LD="$llvm/root/usr/lib/llvm-19/bin/wasm-ld"; fi
    fi
  fi
fi
export BLOOD_CC="${BLOOD_CC:-$(command -v clang-19)}"
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-$(command -v wasm-ld-19)}"
"$BLOOD_CC" --version | head -1
"$BLOOD_WASM_LD" --version
export BLOOD_CACHE_DIR=$(realpath -m "${BLOOD_CACHE_DIR:-$root/build/compiler-cache}")
mkdir -p "$BLOOD_CACHE_DIR"
# The frozen build consumes the checked-in package lock and vocal assets.
# Test the engine and the exact score/renderer uploaded to production.
blood pkg fetch
blood --frozen test bloodtracks --release
blood --frozen test demo --release
BLOODTRACKS_BUNDLE=1 BLOODTRACKS_COMPARISON_NATIVE=1 ./tools/build.sh
./build/bloodtracks render build/mix.wav
VERIFY_ALL_STEMS=1 node tools/verify.mjs build/mix.wav
node tools/verify-realtime.mjs dist/engine.wasm
node tools/verify-tempo.mjs
node tools/verify-models.mjs
node tools/full-realtime-oracle.mjs dist/engine.wasm dist/engine.wasm
node tools/verify-stream.mjs dist/engine.wasm
node tools/verify-seeks.mjs dist/engine.wasm

./build/comparison-native render build/comparison-mix.wav
node tools/verify-comparison.mjs build/comparison-mix.wav

# Exercise both live consumers against the independent offline catalog.
export RT_MODULE=build/comparison-engine.wasm RT_DIR=dist/comparison
node tools/verify-stream.mjs "$RT_MODULE"
node tools/verify-seeks.mjs "$RT_MODULE"
