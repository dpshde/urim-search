# `urim_search` Blood `0.0.23` vs. Rust Parity & Shootout Report

**Date:** 2026-12-26  
**Compiler:** `blood 0.0.23 (#d1b78d0b)` vs. `rustc 1.100.1`  
**Host:** Apple Silicon (macOS arm64), Bun `1.2.1`  
**Engine Version:** `v10-Det` (`SearchPackV3`, `31,086` BSB+KJV verses, `1,068,333` postings, full-canon 9,552-verse quoted-speech Context Guard)

## Package Architecture (Matching `dpshde/grab-bcv`)

- **Root library (`package.blood` -> `urim_search`):** `caps: []`, `test_caps: []`, zero `std.Unsafe`, zero external dependencies (`blood/lib/`).
- **C-ABI / WASM / CLI wrapper (`blood/cabi/package.blood` -> `urim_search_cabi`):** `ffi: Ffi { symbols: ["urim_*"] }`, 100% safe slice ABI (`urim_compile_bundle`, `urim_compile_pack`, `urim_snapshot_verse_count`, `urim_search`, `urim_books`).

## Verified Parity Gate (`[measured]`)

- `blood check --all-errors`: **PASS**
- `blood lint`: **0 errors, 0 warnings**
- `blood test` (`test_caps: []`): **6/6 PASS** (including `URIM1` bundle compile, evaluative Context Guard, structural common-English book hints, and suffix-safe typo snapping)
- `bun blood/harness/verify-parity.mjs`:
  - **`56/56`** exact Top-5 parity (`bareBook`, `bookHint`, `chapterHint`, `snapped`, `top5`) against Rust `urim_wasm.wasm`
  - **`7/7`** `v10-Det` red-team probes (`lottery`, `curse god and die`, `job layoff`, `patriarchy`, `only begotten son`, `shepard`, inline `(Psalm 23:1)`) **100% identical**
  - Archaic KJV rendering verified (`JHN.3.16`)
  - WebAssembly imports: **`0` imports**

## ABBA-Interleaved Benchmark (`[measured]`, 56 Golden Queries × 4 Rounds)

| Target | Binary Size | Startup / Load* | Latency p50 | Latency p95 | Peak Linear RAM |
|---|---:|---:|---:|---:|---:|
| **Blood WASM (`--opt 3 --lto thin`, precompiled ILGX)** | `507.7 KB` (0 imports) | `6.3 ms` *(memcpy)* | **`0.213 ms`** | **`0.621 ms`** | **`36.9 MB`** |
| **Blood WASM (`--opt z --lto full`, precompiled ILGX)** | **`352.4 KB`** (0 imports) | `4.2 ms` *(memcpy)* | `0.270 ms` | `0.689 ms` | **`36.9 MB`** |
| **Rust WASM (`packages/js/urim_wasm.wasm`, URIM1)** | `375.0 KB` | `314.2 ms` *(gunzip+build)* | `0.277 ms` | `0.800 ms` | — |
| **Blood Native ARM64 (`--opt 3 --lto full`, ILGX)** | Native CLI | — | **`0.184 ms` mean** | — | — |

*\*Startup comparison caveat: Blood's `4.2–6.3 ms` measures WASM instantiation + `memcpy` of a pre-compiled `ILGX` snapshot already read from disk, whereas Rust's `314.2 ms` measures `createSearch()` end-to-end (disk read + `gunzip` + UTF-8/JSON parsing + full WAND index compilation from `URIM1`). Query latencies (`p50`/`p95`) are directly apples-to-apples over identical warmed engines.*

## Reproduce

```bash
./blood/run-compare.sh
```
