# Changelog

All notable changes to `urim-search` are documented in this file.

## [0.1.0] - 2026-12-26

Initial standalone open-source release of `urim-search` (shipping the hardened `v10-Det` engine and `SearchPackV3` / `UrimBundleV1` artifacts):

- **Core (`crates/urim-search`):** Zero-dependency `#![forbid(unsafe_code)]` Rust engine implementing 10-channel WAND-unified postings, dual-translation BSB+KJV indexing, offline SPLADE++ sparse expansion, demand-denoised OpenBible topics, systematic modern & theological OOV concept bridges, ±3 narrative pericope context diffusion, QPP-NQC abstention confidence, structural common-English book disambiguation, suffix-safe typo snapping, full-canon 9,552-verse quoted-speech Context Guard (`cg`), and glass-box `explain()` traces.
- **Self-Contained `URIM1` Bundle (`data/urim-bundle.urim.{br,gz}`):** Pre-aligned verbatim BSB (CC0) + KJV (PD) + `SearchPackV3` in a single length-framed UTF-8 payload eliminating manual corpus alignment.
- **Packages & Bridges:**
  - `crates/urim-search` (`cargo add urim-search`)
  - `crates/urim-wasm` + `packages/js` (`npm i urim-search`, 375 KB WASM, zero npm runtime deps)
  - `crates/urim-ffi` (`include/urim_search.h`) + `packages/python` (`pip install urim-search`, zero Python runtime deps)
  - `crates/urim-cli` (`urim` standalone CLI with `query`, `explain`, `info`, `bench`)
- **Reproducible Pipeline & Public Benchmarks:** Full open-source distillation pipeline (`pipeline/`), pluggable judge support, 56 golden parity vectors (`bench/golden-vectors.json`), and zero-human-touch `Holdout-V2` (`bench/holdout-v2.json`, 150 virgin queries) with un-handicapped neural & lexical comparators.
