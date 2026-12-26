# Security Policy

## Architectural Security Guarantees

`urim-search` is designed to be auditable, offline-first, and safe to embed in untrusted client environments:

1. **Zero `unsafe` in Core:** `crates/urim-search` enforces `#![forbid(unsafe_code)]` at compile time and has **zero external Rust crate dependencies**.
2. **Zero Network / Telemetry:** Neither the Rust core, WASM module, C-FFI library, JS/TS wrapper, Python wrapper, nor CLI ever opens a network socket or phones home during search or explanation.
3. **Bounded Parsing:** JSON parsing enforces strict recursion depth bounds (`MAX_JSON_DEPTH = 128`), and `URIM1` bundle loading checks exact byte-length boundaries and verse-count alignment (`verseCount == pack.n`) before indexing.
4. **Reproducible Supply Chain:** All GitHub Actions are pinned to 40-character commit SHAs, and release artifacts publish SHA-256 checksums (`data/checksums.sha256`).

## Reporting a Vulnerability

Please open a private GitHub Security Advisory on `dpshde/urim-search` with a minimal reproducer (for example, a malformed `URIM1` or `SearchPackV3` payload causing a panic or unexpected resource spike).
