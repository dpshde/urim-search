# Urim Search — Agent Guide

## Single-Source-of-Truth Core (`crates/urim-search` → WASM / C-FFI / CLI / Blood Parity)
- `crates/urim-search` (**zero external dependencies**, `#![forbid(unsafe_code)]`) is the canonical implementation of:
  - 85-book canonical book catalog & O(1) alias lookup (`src/canon.rs`)
  - `URIM1` pre-aligned bundle & TSV corpus loader (`src/corpus.rs`)
  - Zero-ML `v10-Det` deterministic Scripture search engine (`src/engine.rs`)
  - Glass-box `explain()` query trace inspector (`src/explain.rs`)
  - Zero-dependency JSON parser/encoder (`src/json.rs`)
- **Never duplicate scoring, tokenization, book-hint extraction, or Context Guard logic in JS/TS (`packages/js/`) or Python (`packages/python/`).** Thin wrappers call `urim_wasm.wasm` or `liburim_ffi`.
- **Blood Package Parity (`package.blood` + `blood/`):** `urim_search` (pure `caps: []`, zero-`std.Unsafe` Blood library) and `urim_search_cabi` (`blood/cabi`, 0-import WASM + native CLI + C `staticlib`) are maintained in lockstep with `crates/urim-search` and verified against all 56 golden vectors via `blood/run-compare.sh`.

## Zero-Drift Sync & Verification
- **Single committed data artifact:** `data/urim-bundle.urim.br` (plus `data/checksums.sha256`) is the sole committed data file in git. Derived artifacts (`data/urim-bundle.urim.gz`, `data/search-pack.json.br`, `packages/js/{urim_wasm.wasm,urim-bundle.urim.gz,search-pack.json.br}`) are gitignored and generated deterministically by `mise run sync` and release CI. Raw UTF-8 unpack goes into gitignored `pipeline/work/` (`mise run data:unpack`), and upstream downloads go into gitignored `pipeline/cache/` (`mise run pipeline:fetch`).
- Never hand-copy or force-commit `.wasm`, `.urim.gz`, `search-pack.json.br`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, or `llms-full.txt`.
- Run `mise run sync` (executes `bun scripts/sync.mjs`) after modifying Rust, docs, skills, or data packs.
- Run `mise run check` (executes `bun scripts/verify_all.mjs`) to verify:
  - Rust `urim-search` zero dependencies, `#![forbid(unsafe_code)]`, `-D dead_code -D unused_imports`
  - Lockstep versions across `Cargo.toml`, `packages/js/package.json`, `packages/python/pyproject.toml`, `package.blood`, `blood/cabi/package.blood`, `server.json`
  - Canonical `data/urim-bundle.urim.br` SHA-256 (`data/checksums.sha256`), gitignored derived-binary hygiene, and package mirrors
  - JS/WASM, Python C-FFI, `urim` CLI, and `urim mcp` stdio MCP parity
  - 56/56 golden vectors (`bench/golden-vectors.json`)
  - 40-char SHA-pinned GitHub Actions & zero secret leaks

## Anti-Cheating Benchmark Discipline
- Never tune rules, whitelists, or pack weights on `bench/holdout-v2.json`.
- Every comparator benchmark must index un-handicapped `"<Book Name> <Chapter>:<Verse> — <BSB text>"` headers.
- Every pack input must be MIT, CC0, Public Domain, or CC-BY (attributed in `THIRD_PARTY_NOTICES.md`). Never commit scraped third-party copyrighted prose or API keys.

## Releases
- Keep all manifests at identical SemVer versions. Never cut a `1.0.0` / `X.0.0` major release without explicit human approval.
- Tag `vX.Y.Z` triggers `.github/workflows/release.yml` (OIDC Trusted Publishing to npm, crates.io, PyPI + GitHub Release assets).
