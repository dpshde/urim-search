# Contributing to `urim-search`

Thank you for helping make offline, portable Scripture search faster, clearer, and more trustworthy!

## Core Engineering Invariants

1. **Single-Source-of-Truth Core (`crates/urim-search`):**
   - Never duplicate stemming, tokenization, book-hint extraction, scoring, or Context Guard logic in TypeScript, Python, Swift, or Go.
   - `crates/urim-search` must keep `#![forbid(unsafe_code)]` and **zero external crate dependencies**.
2. **Zero-Drift Mirrors:**
   - Never hand-copy `.wasm`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, or `.urim.gz` mirrors into `packages/`. Run `mise run sync` and verify with `mise run check`.
3. **Leak-Free Benchmark Integrity:**
   - Never add queries, substrings, or bespoke overrides targeting `bench/holdout-v2.json` (or any sealed eval suite).
   - Every proposed ranking change must fix a **general structural root cause** (not a narrow keyword whitelist) and be measured against **un-handicapped** baselines (`Book Chapter:Verse — ` headers indexed on all comparators).
4. **Open-License Provenance Only:**
   - Never commit proprietary Bible translations, scraped copyrighted articles, or API keys. All pack inputs must be Public Domain, CC0, MIT/Apache-2.0, or CC-BY (attributed in `THIRD_PARTY_NOTICES.md`).

## Local Verification

```bash
mise run sync
mise run check
```
