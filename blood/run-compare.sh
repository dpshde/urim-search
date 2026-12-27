#!/usr/bin/env bash
set -euo pipefail

BLOOD_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$BLOOD_DIR/.." && pwd)"
EXPECTED_BLOOD_VER="0.0.23"
CI_MODE=0

for arg in "$@"; do
  case "$arg" in
    --ci) CI_MODE=1 ;;
    -h|--help)
      echo "Usage: $0 [--ci]"
      echo "  --ci    Fast CI parity gate (check, lint, test, --opt 2 --lto off CLI+WASM, 56/56 golden parity; skips LTO full, staticlib & ABBA shootout)"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

if [[ -n "${BLOOD_BIN:-}" && -x "${BLOOD_BIN}" ]]; then
  BLOOD="$BLOOD_BIN"
elif command -v blood >/dev/null 2>&1; then
  BLOOD="$(command -v blood)"
elif [[ -x "$HOME/.blood/bin/blood" ]]; then
  BLOOD="$HOME/.blood/bin/blood"
else
  echo "Error: Blood compiler not found (install blood on PATH or set BLOOD_BIN)." >&2
  exit 1
fi

BLOOD_VER="$("$BLOOD" --version 2>/dev/null || echo "unknown")"
HOST_ARCH="$(uname -m)"

if [[ "$BLOOD_VER" != *"$EXPECTED_BLOOD_VER"* ]]; then
  echo "Note: running with '$BLOOD_VER' (CI pins blood $EXPECTED_BLOOD_VER)." >&2
fi

if [[ "$CI_MODE" == "1" ]]; then
  echo "==============================================================================="
  echo " URIM-SEARCH — Blood ($BLOOD_VER) Fast CI Parity Gate"
  echo "==============================================================================="

  echo ""
  echo "[1/3] Blood check, lint, and zero-capability unit tests..."
  (cd "$ROOT" && \
    "$BLOOD" check --all-errors && \
    "$BLOOD" lint && \
    "$BLOOD" test)

  echo ""
  echo "[2/3] Compiling Native ($HOST_ARCH) CLI (--opt 2 --lto off) and 0-import WASM (--opt 2 --lto thin)..."
  mkdir -p "$BLOOD_DIR/build"
  (cd "$ROOT" && \
    "$BLOOD" build urim_search_cabi.main --release --opt 2 --lto off -o blood/build/urim_blood && \
    "$BLOOD" build urim_search_cabi --release --opt 2 --lto thin --target wasm32-unknown-unknown --emit cdylib -o blood/build/urim_search_ci.wasm)

  echo ""
  echo "[3/3] Running 56/56 Blood golden parity, v10-Det red-team & 0-import WASM gate..."
  (cd "$ROOT" && bun blood/harness/verify-parity.mjs --golden-only --wasm blood/build/urim_search_ci.wasm)
  exit 0
fi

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
echo "[2/4] Compiling Native ($HOST_ARCH) CLI, C staticlib + header, and 0-import WASM..."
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
