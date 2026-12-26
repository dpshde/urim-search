#!/usr/bin/env bash
set -euo pipefail

BLOOD_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$BLOOD_DIR/.." && pwd)"

if [[ -n "${BLOOD_BIN:-}" && -x "${BLOOD_BIN}" ]]; then
  BLOOD="$BLOOD_BIN"
elif [[ -x "$ROOT/../interleaf-blood/.toolchain/blood-0.0.23/blood" ]]; then
  BLOOD="$ROOT/../interleaf-blood/.toolchain/blood-0.0.23/blood"
elif [[ -x "$HOME/.blood/bin/blood" ]]; then
  BLOOD="$HOME/.blood/bin/blood"
else
  echo "Error: Blood compiler not found (set BLOOD_BIN)." >&2
  exit 1
fi

BLOOD_VER="$("$BLOOD" --version 2>/dev/null || echo "unknown")"

echo "==============================================================================="
echo " URIM-SEARCH — Blood ($BLOOD_VER) vs Rust Zero-Drift Gate & Shootout"
echo "==============================================================================="

echo ""
echo "[1/4] Blood check, lint, and zero-capability unit tests..."
(cd "$ROOT" && \
  "$BLOOD" check --all-errors && \
  "$BLOOD" lint && \
  "$BLOOD" test)

echo ""
echo "[2/4] Compiling Native ARM64 CLI, C staticlib + header, and 0-import WASM..."
mkdir -p "$BLOOD_DIR/build"
(cd "$ROOT" && \
  "$BLOOD" build urim_search_cabi.main --release --opt 3 --lto full -o blood/build/urim_blood && \
  "$BLOOD" build urim_search_cabi --release --opt 3 --lto off --emit staticlib --emit-header blood/build/urim_search_blood.h -o blood/build/liburim_search_blood.a && \
  "$BLOOD" build urim_search_cabi --release --opt z --lto full --target wasm32-unknown-unknown --emit cdylib -o blood/build/urim_search_optz.wasm && \
  "$BLOOD" build urim_search_cabi --release --opt 3 --lto thin --target wasm32-unknown-unknown --emit cdylib -o blood/build/urim_search_o3.wasm)

echo ""
echo "[3/4] Running 56/56 Blood-vs-Rust exact golden parity & Context Guard harness..."
(cd "$ROOT" && bun blood/harness/verify-parity.mjs)

echo ""
echo "[4/4] Running ABBA-interleaved Blood WASM vs Rust WASM shootout..."
(cd "$ROOT" && bun blood/harness/bench-compare.mjs)
