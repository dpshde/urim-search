# `urim-search`

Offline, portable, deterministic Scripture search engine in pure `#![forbid(unsafe_code)]` Rust with **zero external crate dependencies**.

- **Zero ML at runtime, zero network calls:** Compiles a 10-channel WAND-unified inverted index over 31,086 BSB + KJV verses into flat arenas with reusable `SearchScratch` buffers (`~0.15 ms` p50 native).
- **Full-canon Context Guard (`cg`):** Suppresses misquoted or flawed-speaker proof-text traps on evaluative questions while keeping literal quote lookups intact.
- **Glass-box `explain()` traces:** Inspect normalization, book/chapter hints, typo snaps, per-hit matched channels, QPP-NQC confidence, and Context Guard flags.

## Install

```bash
cargo add urim-search
```

## Quick Start

### 1. Inline / Bring-Your-Own Corpus (No External Data Files Needed)

```rust
use urim_search::{Engine, SearchOptions};

let tsv = concat!(
    "JHN.3.16\tFor God so loved the world that He gave His one and only Son.\tFor God so loved the world, that he gave his only begotten Son.\n",
    "ROM.8.28\tAnd we know that God works all things together for the good of those who love Him.\n",
);
let mut urim = Engine::from_corpus_and_pack(tsv, None)?;
let res = urim.search("only begotten son", &SearchOptions::default());
assert_eq!(res.results[0].canonical_ref, "JHN.3.16");
```

### 2. Full 31,086-Verse Pre-Aligned `URIM1` Bundle

Download `urim-bundle.urim.gz` (or `.urim.br`) from [GitHub Releases](https://github.com/dpshde/urim-search/releases), decompress it to UTF-8 (e.g., `gunzip -c urim-bundle.urim.gz > urim-bundle.urim` or via `flate2`), and load it with `Engine::from_bundle_str`:

```rust
use urim_search::{Engine, SearchOptions};

let bundle_utf8 = std::fs::read_to_string("urim-bundle.urim")?;
let mut urim = Engine::from_bundle_str(&bundle_utf8)?;
let res = urim.search("is it a sin to play the lottery", &SearchOptions::default());

for hit in &res.results[..5.min(res.results.len())] {
    println!("{} ({:.2}): {}", hit.canonical_ref, hit.score, hit.text);
}
```

## Documentation & Links

- [Repository & Benchmarks](https://github.com/dpshde/urim-search#readme)
- [Architecture Walkthrough](https://github.com/dpshde/urim-search/blob/main/docs/architecture.md)
- [Wire Format (`SearchPackV3` & `UrimBundleV1`)](https://github.com/dpshde/urim-search/blob/main/docs/pack-format.md)
- [License & Third-Party Data Notices](https://github.com/dpshde/urim-search/blob/main/THIRD_PARTY_NOTICES.md)
