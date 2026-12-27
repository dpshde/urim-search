# Urim Search

**Offline, portable, deterministic Scripture search.**  
Zero ML at runtime. Zero external dependencies in core. Sub-millisecond latency (`0.11 ms` native, `0.25 ms` WASM). Fits in a **`798 KB` pack** (or a **`2.46 MiB` self-contained bundle** including verbatim BSB + KJV text) — **100% strictly permissive (`MIT + CC0 + PD + CC-BY 4.0`)**.

> Named for the *Urim* (Exodus 28:30) — a carried, zero-infrastructure instrument of light and discernment.

`urim-search` is the single open-source home for:
- **Packages:** Rust (`crates/urim-search`), JS/TS WebAssembly (`packages/js`), Python C-FFI (`packages/python`), C ABI (`crates/urim-ffi`), pure Blood (`package.blood` + `blood/cabi`), and standalone CLI + offline stdio MCP (`urim mcp`).
- **Agent-Ready Discovery:** [`llms.txt`](./llms.txt), [`llms-full.txt`](./llms-full.txt), [`AGENTS.md`](./AGENTS.md), [`skills/urim-search/SKILL.md`](./skills/urim-search/SKILL.md), and [`server.json`](./server.json) (`urim mcp`).
- **Prebuilt Open Artifacts:** Single canonical `data/urim-bundle.urim.br` in git (pre-aligned BSB CC0 + KJV PD + `SearchPackV3`), with `.urim.gz`, `search-pack.json.br`, and `urim_wasm.wasm` derived automatically by `mise run sync` and published on GitHub Releases & npm.
- **Transparency & Verification:** Glass-box `explain()` traces, deep architecture docs (`docs/`), Context Guard re-distillation & verification pipeline (`pipeline/`), and leak-free public benchmarks (`bench/`).

---

## Quick Start (3 Lines, Zero Setup)

### Standalone CLI & Offline MCP (macOS, Linux, Windows via `mise`)

```bash
mise use -g github:dpshde/urim-search
urim "is it a sin to play the lottery"
urim explain "should a suffering person curse god and die"
urim mcp   # offline stdio MCP server (4 tools, 2 resources)
```

### JavaScript / TypeScript (Node, Bun, Deno, Browser, Cloudflare Workers)

```bash
npm install urim-search
```

```ts
import { createSearch } from "urim-search";

const urim = await createSearch(); // loads bundled WASM + pre-aligned BSB/KJV pack
const res = urim.query("is it a sin to play the lottery", { limit: 5 });

for (const hit of res.results) {
  console.log(`${hit.ref} (${hit.score.toFixed(2)}): ${hit.text}`);
}
```

### Rust

```bash
cargo add urim-search
```

```rust
use urim_search::{Engine, SearchOptions};

// Download & gunzip urim-bundle.urim.gz from GitHub Releases (or pass your own TSV to Engine::from_corpus_and_pack)
let bundle = std::fs::read_to_string("urim-bundle.urim")?;
let mut urim = Engine::from_bundle_str(&bundle)?;
let res = urim.search("love your enemies", &SearchOptions::default());
```

### Python

```bash
pip install urim-search
```

```python
from urim_search import create_search

urim = create_search()
for hit in urim.search("job layoff and unemployment", limit=5)["results"]:
    print(f"{hit['ref']} ({hit['score']:.2f}): {hit['text']}")
```

### Blood (Zero-Capability Pure Library + 0-Import WASM)

```blood
// package.blood -> deps: [Dep { name: "urim_search", source: .Path { path: "../urim-search" } }]
let res = urim_search.search_once(ilgx_snapshot, "is it a sin to play the lottery", 5u64)
```

Runs with `caps: []`, zero `std.Unsafe`, `352.5 KB` 0-import WASM (`4.4 ms` cold load, `0.214–0.263 ms` p50), and verified `56/56` exact parity with Rust (`./blood/run-compare.sh`, [`blood/BENCHMARK_REPORT.md`](./blood/BENCHMARK_REPORT.md)).

---

## How Urim Search Works

Most modern semantic search engines ship a `170 MB–1.2 GB` neural encoder, pay `8–68 ms` per query on a GPU, and still fall for **proof-text traps** (quoting Satan, Job's rebuked friends, or mocking accusers verbatim when a user asks an evaluative question).

`urim-search` takes the opposite approach: **distill linguistic, topical, OOV-concept, and speaker-context knowledge once offline into a compact `798 KB` pack (`SearchPackV3`), then execute a deterministic, inspectable `#![forbid(unsafe_code)]` Rust retrieval engine in `< 0.3 ms` completely offline.**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/architecture-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/architecture-light.svg">
    <img alt="Urim Search architecture: offline distillation produces 798 KB SearchPackV3, feeding the 0-ML Rust runtime pipeline (Parse, Recall, Guard) to return ranked verses and explain traces in 0.11 ms native or 0.25 ms WASM." src="./docs/assets/architecture-light.svg" width="840">
  </picture>
</p>

### See Inside Any Query (`urim explain`)

Every binding exposes `explain(query)` so anyone can inspect *why* a verse ranked where it did:

```text
$ urim explain "should a suffering person curse god and die" --limit 3

  Explain  "should a suffering person curse god and die"  (0.47 ms)
  normalized   should a suffering person curse god and die
  signal       confidence 2.16 (low) · evaluative=true · bare_book=false

  Tokens
    suffering      stem=suffering    corpus=true pack=true  syn=[suffer, trial, tribulation, affliction, ...]
    person         stem=person       corpus=true pack=true
    curse          stem=curs         corpus=true pack=true
    god            stem=god          corpus=true pack=true
    die            stem=die          corpus=true pack=true  syn=[dead, death, perish, grav]

  Results
  1  Romans 5:3  ROM.5.3 · score=22.45 · pop=113 · prior=1.33 · clean
     bsb=[suffering]  pack=[god]
     Not only that, but we also rejoice in our sufferings, because we know
     that suffering produces perseverance;

  2  Ezekiel 18:20  EZK.18.20 · score=21.93 · pop=90 · prior=1.29 · clean
     bsb=[die]  pack=[curse, god]
     The soul who sins is the one who will die. A son will not bear the
     iniquity of his father, and a father will not bear the iniquity of his
     son...

  3  1 Peter 3:18  1PE.3.18 · score=21.80 · pop=69 · prior=1.25 · clean
     bsb=[god]  pack=[suffering, die]
     For Christ also suffered for sins once for all, the righteous for the
     unrighteous, to bring you to God. He was put to death in the body but
     made alive in the Spirit,
```

Notice what *didn't* rank `#1`: **Job 2:9** (*"Curse God and die!"* — spoken by Job's grieving wife and rebuked in 2:10). Because `evaluative_question=true`, Context Guard suppresses the flagged trap verse even though `"curse god and die"` matches verbatim, whereas typing the literal quote `"curse god and die"` without an evaluative question frame still retrieves `JOB.2.9` for study!

Read the full mathematical & systems walkthrough in [`docs/architecture.md`](./docs/architecture.md).

---

## Honest Benchmarks

Tested on **`Holdout-V2`** (`150` unseen queries frozen before evaluation in [`bench/holdout-v2.json`](./bench/holdout-v2.json)). Every baseline received the same `"Book Ch:V — "` reference headers alongside verse text (zero artificial prose-only handicaps) and complete Top-5 judging (`unj=0`).

- **~500× smaller full bundle (~1,560× pack-only) & ~160× faster than a 0.6B GPU model:** `2.46 MiB` full BSB+KJV bundle (`798 KB` pack-only) / `0.11 ms` CPU (`~0.25 ms` WASM) vs `1.25 GB` FP16 weights / `18.6 ms` GPU.
- **Higher exact human accuracy (`40.7%` Top-1, `64.0%` Top-5, `0.514` MRR vs `29.3%` / `50.7%` / `0.377`)** on unseen queries.
- **Lowest proof-text trap rate (`26.7%` on adversarial traps)** vs `73.3%` for `Harrier-0.6B` and `80.0%` for `BGE-Reranker`.

| Engine | Footprint | Latency (p50) | Holdout-V2 Top-1 / Top-5 | HardTrap@1 (lower is safer) |
|---|---:|---:|---:|---:|
| **`urim-search` (`v0.2`, 0-ML, 100% permissive)** | **798 KB** | **0.11 ms CPU** | **40.7% / 64.0%** | **26.7%** |
| Hybrid (`urim` + Harrier-0.6B) | 1.25 GB | ~19 ms GPU | 41.3% / 63.3% | 40.0% |
| Harrier-0.6B (dense neural) | 1.25 GB | 18.6 ms GPU | 29.3% / 50.7% | 73.3% |
| BGE-Reranker (cross-encoder) | 2.32 GB | 68.0 ms GPU | 27.3% / 51.3% | 80.0% |
| BM25 BSB+KJV (0-ML lexical) | 2.8 MB | 0.60 ms CPU | 28.0% / 40.7% | 66.7% |
| BGE-Small (33M dense) | 173 MB | 7.5 ms GPU | 24.7% / 37.3% | 60.0% |
| SPLADE++ (110M sparse) | 480 MB | 13.4 ms GPU | 20.0% / 35.3% | 60.0% |

<details>
<summary>More suites: Blind-280, GotQuestions-154, Judge NDCG@5 &amp; Adversarial HardTrap@1</summary>

| Engine | Holdout-V2 NDCG@5 | HardTrap@1 (lower is safer) | Blind-280 NDCG@5 | GotQuestions-154 Top-1 |
|---|---:|---:|---:|---:|
| **`urim-search` (`v10-Det`)** | 0.599 | **26.7%** | 0.792 (`0.8%` trap) | **55.8%** (`1.3%` trap) |
| Hybrid (`urim` + Harrier-0.6B) | **0.645** | 40.0% | **0.808** (`1.6%` trap) | 51.9% (`5.8%` trap) |
| Harrier-0.6B (FP16) | 0.609 | 73.3% | 0.753 (`3.5%` trap) | 46.1% (`8.4%` trap) |
| BGE-Reranker-Base | 0.591 | 80.0% | 0.767 (`3.5%` trap) | 37.7% (`5.2%` trap) |
| Hybrid BM25 + BGE-Small | 0.515 | 73.3% | 0.669 (`4.3%` trap) | 32.5% (`6.5%` trap) |
| BM25 BSB+KJV (0-ML) | 0.458 | 66.7% | 0.617 (`5.5%` trap) | 31.8% (`7.1%` trap) |
| SPLADE++ (110M) | 0.454 | 60.0% | 0.611 (`3.1%` trap) | 30.5% (`11.0%` trap) |
| BGE-Small (33M) | 0.453 | 60.0% | 0.620 (`4.3%` trap) | 32.5% (`9.1%` trap) |

Full 9-strategy tables, per-pillar breakdowns, and anti-cheating audit live in [`docs/benchmarks.md`](./docs/benchmarks.md).

</details>

### Where `urim-search` Dominates vs. Honest Neural Boundaries (`Holdout-V2` Pillars)

- **`urim-search` dominates:**
  - **Virgin 1563 Heidelberg Catechism Q&A (`n=60`):** `28.3%` Human T1 (`1.56` D2 T1) vs `10.0%` (`1.22`) for `Harrier-0.6B` — nearly **3× higher** human accuracy.
  - **Ambiguous everyday book-name phrases (`n=15`, e.g., *"job burnout"*, *"mark my words"*):** `#1 overall` (`60.0%` Human T1, `0%` trap) vs `46.7%` for `Harrier-0.6B`.
  - **Full-canon proof-text traps (`n=15`):** `#1 safest` (`26.7%` HardTrap vs `73.3%` for `Harrier-0.6B` and `80.0%` for `BGE-Reranker`).
  - **Archaic KJV→BSB deep-tail recall (`n=30`):** `80.0%` Human T1 vs `53.3%` for `Harrier-0.6B`.
- **Honest limits where a `0.6B` dense model still helps:**
  - **Zero-lexical-overlap modern paraphrases (`n=15`):** `Harrier-0.6B` reaches `80.0%` Human T1 vs `46.7%` for `urim-search` (still `7×` higher than raw `BM25` at `6.7%`).
  - **Intentionally unlisted modern slang (`n=15`):** `Harrier-0.6B` (`1.32` D2 T1) beats `urim-search` (`1.00`) when a modern word was deliberately omitted from `pipeline/oov_lexicon.json`.
  - **Best of both worlds:** If you have a GPU server, Reciprocal Rank Fusion (`urim-search` + `Harrier-0.6B`) wins `#1` D2 NDCG@5 across all three suites (`0.645` / `0.808` / `0.698`). See [`docs/integration.md`](./docs/integration.md).

---

## Repository Map & Deep-Dive Docs

| Path | What lives here |
|---|---|
| [`crates/urim-search`](./crates/urim-search) | Single-source `#![forbid(unsafe_code)]`, **0-dependency** Rust engine + `explain()` |
| [`crates/urim-wasm`](./crates/urim-wasm) | Thin `wasm32-unknown-unknown` bridge (`375 KB` raw WASM) |
| [`crates/urim-ffi`](./crates/urim-ffi) | Thread-safe C99 ABI (`include/urim_search.h`, `staticlib` + `cdylib`) for Python/Swift/Go/C |
| [`crates/urim-cli`](./crates/urim-cli) | Single-file `urim` CLI (`4.0 MB` with embedded BSB+KJV+pack fallback + offline `urim mcp` server) |
| [`package.blood`](./package.blood) / [`blood/`](./blood/BENCHMARK_REPORT.md) | Pure `caps: []`, zero-`std.Unsafe` Blood library (`urim_search`) + `urim_search_cabi` (`352 KB` 0-import WASM, `56/56` Rust parity) |
| [`llms.txt`](./llms.txt) / [`skills/`](./skills/urim-search/SKILL.md) | Agent-ready discovery (`llms-full.txt`, `SKILL.md`, `AGENTS.md`, `server.json`) |
| [`packages/js`](./packages/js) | `npm` package `urim-search` (ESM + TS types, zero runtime npm deps) |
| [`packages/python`](./packages/python) | `PyPI` package `urim-search` (stdlib `ctypes` + `gzip`, zero runtime deps) |
| [`data/`](./data) | Single committed canonical `urim-bundle.urim.br` (`2.46 MiB`) + `checksums.sha256` (`urim-bundle.urim.gz` and `798 KB` `search-pack.json.br` derived via `mise run data:derive` & uploaded on Releases) |
| [`pipeline/`](./pipeline) | Upstream source fetcher (`fetch_sources.mjs`), bundle unpack/rebuild (`build_bundle.mjs`), Context Guard & non-NC distillation (`distill_pack.mjs`), judge prompts & OOV lexicon (`sources.json`) |
| [`bench/`](./bench) | 56 golden parity vectors, sealed 150-query `Holdout-V2`, and un-handicapped baseline scripts |
| [`docs/architecture.md`](./docs/architecture.md) | Complete mathematical & systems walkthrough of the scoring engine |
| [`docs/pack-format.md`](./docs/pack-format.md) | Byte-for-byte `SearchPackV3` and `UrimBundleV1` (`URIM1`) format specification |
| [`docs/distillation.md`](./docs/distillation.md) | How to reproduce `SearchPackV3` from scratch (Gemini Decisions API v2 or local Ollama/vLLM) |
| [`docs/benchmarks.md`](./docs/benchmarks.md) | Complete 3-suite benchmark matrix, per-pillar breakdown & red-team lessons |
| [`docs/integration.md`](./docs/integration.md) | Integrating into Interleaf, `route.bible`, Cloudflare Workers, iOS/Swift, Go, and hybrid search |

---

## Recreate & Verify Everything Locally

```bash
mise run sync           # derive .urim.gz & search-pack.json.br, build WASM/FFI/CLI & sync mirrors
mise run data:unpack    # unpack canonical .urim.br -> raw UTF-8 corpus.tsv + readable search-pack.json in pipeline/work/
mise run pipeline:fetch # fetch open upstream sources (BSB, KJV, OpenBible, Nave's) into gitignored pipeline/cache/
mise run pack:strip-nc  # emit strictly permissive (non-NC) SearchPackV3 without SPLADE sp/bi
mise run check:all      # verify Rust/WASM/FFI/Python/CLI/MCP, pack integrity & run core benchmarks
mise run bench:all      # run golden parity, Holdout-V2, native CLI & BM25 baseline (add `blood:compare` if Blood is installed)
```

## License & Provenance

- **Code (`crates/`, `packages/`, `pipeline/`, `bench/`, `scripts/`, `blood/`):** [MIT License](./LICENSE).
- **Bundled Scripture & Signals (`data/`):** **100% strictly permissive & commercially clean** — verbatim **Berean Standard Bible (CC0 1.0)**, **King James Version (Public Domain)**, **Nave's Topical Bible (Public Domain)**, **OpenBible.info Topics & Cross-References (CC-BY 4.0)**, and MIT OOV lexicon (zero Non-Commercial tables). See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
