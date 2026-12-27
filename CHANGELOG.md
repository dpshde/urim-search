# Changelog

All notable changes to `urim-search` are documented in this file.

## [0.1.3] - 2026-12-26

- **Zero-Dependency Typographic CLI (`crates/urim-cli`):** Upgraded `urim`, `urim explain`, `urim info`, and `--help` with TTY-aware 16-color ANSI styling (`std::io::IsTerminal`, `NO_COLOR`, `CLICOLOR`, `--plain`, `--color`, `--no-color`), human-readable citations (`1 Timothy 6:10`, `Psalm 23:2`), 74-column soft word-wrapping, quiet peripheral metadata, calibrated low-confidence abstention notices, `-v` / `--scores` opt-in telemetry, and clean unwrapped plain paragraphs when piped.
- **Clean Light/Dark README Architecture SVGs:** Replaced the dense Mermaid flowchart in `README.md` with dedicated `docs/assets/architecture-{dark,light}.svg` diagrams via `<picture>` theme switching.

## [0.1.2] - 2026-12-26

- **Tokenless OIDC Trusted Publishing across npm, crates.io, and PyPI:** Enabled automated GitHub Actions OIDC releases (`urim-search` on npm with provenance, `urim-search` on crates.io, and `urim-search` 4-platform wheels on PyPI).
- **4-Platform PEP 427 Python Wheels (`scripts/build_python_wheel.py`):** Pure-stdlib wheel builder shipping `urim-ffi` native libraries + pre-aligned `urim-bundle.urim.gz` for `linux-x86_64`, `linux-aarch64` (truthful `readelf -V` `manylinux_*` tags), `macos-arm64` (`@rpath/liburim_ffi.dylib` with host-path leak guards), and `windows-x64`, each smoke-tested in an isolated venv before upload.

## [0.1.1] - 2026-12-26

- **Single-File Standalone `urim` CLI (`mise use -g github:dpshde/urim-search`):** Embedded `data/urim-bundle.urim.br` directly inside `urim` as a zero-setup built-in fallback (still respecting `--bundle` / `$URIM_BUNDLE` / local files) so `urim` and `urim mcp` work from any directory with zero companion files.
- **5-Target Native CLI Release Matrix:** Added macOS (`darwin-arm64`, `darwin-x86_64`), Linux (`linux-x86_64`, `linux-arm64`), and Windows (`windows-x86_64`) archives + `urim-search-*.tgz` + idempotent upload in `.github/workflows/release.yml`.
- **Full `mise` Task DAG & Zero-Dep Benchmarks:** Completed `mise.toml` (`[tools]`, `kache`, `bench:all`, `check:all`, `mcp`, opt-in `.githooks/pre-push`) and switched `bench/eval_baselines.py` to stdlib `gzip`.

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
