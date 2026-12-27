# Benchmarks & Red-Team Audit (`docs/benchmarks.md`)

Every metric in this report is **`[measured]`** with **zero unjudged Top-5 bias (`unj=0`)** and **un-handicapped baselines**: all lexical, sparse, dense, hybrid, and cross-encoder comparators indexed `"<Book Name> <Chapter>:<Verse> — <BSB text>"` headers alongside verse prose.

---

## Anti-Cheating Red-Team Protocol

Before publishing `urim-search` (`v10-Det`), we ran an adversarial generalization audit and fixed every non-generalizing weakness at its structural root cause:
1. **Un-Handicapped Reference Headers:** Earlier evaluations indexed bare verse text for neural baselines; here *every* baseline receives full `"Book Chapter:Verse — "` headers (lifting `Harrier-0.6B` from `0.669 → 0.753` on `Blind-280` and `0.557 → 0.620` on `GQ-Blind-154` — and `urim-search` still wins decisively).
2. **Zero-Touch External Holdout (`Holdout-V2`, `150` virgin queries):** `v10-Det` (`engine.rs` + `search-pack.json.br`, `sha256=b6f96dfa1a25`) was **strictly frozen before running `Holdout-V2`** (`sha256=c0d33ea6a8d61a5e`).
3. **Both Judge & Human Ground Truth:** Every suite reports *both* complete-pool blind `gemini-decision-2` scores (`0–3` relevance + trap flag) *and* pure human/objective citation metrics (`Human T1/T5/MRR`, `HardTrap@1`).

---

## 1. Zero-Touch `Holdout-V2` (150 Virgin Queries × 9 Un-Handicapped Strategies)

> **Reproducibility note:** `Holdout-V2` (`bench/holdout-v2.json`), `urim-search` WASM evaluation (`bun bench/eval_holdout_v2.mjs`), and the zero-dep `bm25_ref_bsb_kjv` baseline (`python3 bench/eval_baselines.py --models bm25`) are runnable directly from this repo. Neural GPU comparators and `gemini-decision-2` pooled Top-5 judge rows below were recorded from our upstream GPU evaluation harness on the same frozen corpus and `Holdout-V2` queries; external prediction JSON files can be scored locally via `bun bench/eval_holdout_v2.mjs --preds <file>`.

| # | Strategy | Family | D2 NDCG@5 | D2 T1 (/3) | Good@1 | Trap@1 | Human T1 | Human T5 | Human MRR | HardTrap@1 | `urim` vs This (W/T/L) |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | `hybrid_v10_harrier_ref` | Hybrid RRF (1.2 GB) | **0.645** | **1.809** | **52.0%** | 8.0% | 41.3% | 63.3% | 0.505 | 40.0% | 19.3%W / 54.7%T / 26.0%L |
| 2 | `harrier_ref_0_6b_fp16` | 600M Dense (1.2 GB) | 0.609 | 1.654 | 42.0% | 10.0% | 29.3% | 50.7% | 0.377 | 73.3% | **33.3%W / 36.0%T / 30.7%L** |
| 3 | **`urim-search` (`v10-Det`)** | **0-ML (1.45 MB)** | 0.599 | 1.722 | 48.0% | **4.7%** | **42.0%** | **63.3%** | **0.514** | **26.7%** | 0%W / 100%T / 0%L |
| 4 | `rerank_v10_harrier_bge_ref` | Cross-Enc (2.3 GB) | 0.591 | 1.614 | 44.0% | 11.3% | 27.3% | 51.3% | 0.378 | 80.0% | 36.0%W / 40.0%T / 24.0%L |
| 5 | `hybrid_bm25_bge_ref` | Hybrid BM25+BGE | 0.515 | 1.467 | 39.3% | 9.3% | 28.0% | 48.0% | 0.355 | 73.3% | 40.0%W / 40.0%T / 20.0%L |
| 6 | `bm25_ref_bsb_kjv` | Lexical (0-ML) | 0.458 | 1.321 | 36.0% | 16.0% | 28.0% | 41.3% | 0.338 | 66.7% | 39.3%W / 46.0%T / 14.7%L |
| 7 | `splade_pp_live` | 110M Sparse (480 MB) | 0.454 | 1.206 | 30.7% | 13.3% | 20.0% | 35.3% | 0.266 | 60.0% | 46.7%W / 34.7%T / 18.7%L |
| 8 | `bge_ref_small_fp32` | 33M Dense (173 MB) | 0.453 | 1.300 | 33.3% | 12.7% | 24.7% | 37.3% | 0.304 | 60.0% | 45.3%W / 36.0%T / 18.7%L |
| 9 | `potion_ref_32m` | 32M Static (189 MB) | 0.361 | 0.949 | 20.7% | 10.7% | 12.7% | 25.3% | 0.182 | 40.0% | 54.0%W / 34.0%T / 12.0%L |

### Per-Pillar Breakdown (`Holdout-V2`, D2 T1 / Human T1 / Trap@1)

| Pillar (`N`) | `urim-search` (`v10-Det`) | `hybrid` (`urim` + Harrier) | `harrier_ref_0_6b` | `bge_ref_small` | `bm25_ref_bsb_kjv` |
|---|---|---|---|---|---|
| **Heidelberg Catechism 1563** (`60`) | **1.56** (H: **28.3%** / T: 3.3%) | **1.59** (H: 25.0% / T: 3.3%) | 1.22 (H: 10.0% / T: 1.7%) | 0.94 (H: 10.0% / T: 10%) | 0.93 (H: 8.3% / T: 10%) |
| **Auto KJV→BSB Deep Tail** (`30`) | **2.47** (H: **80.0%** / T: 0%) | 2.48 (H: 83.3% / T: 0%) | 1.97 (H: 53.3% / T: 0%) | 1.58 (H: 43.3% / T: 0%) | **2.76** (H: **100%** / T: 0%) |
| **Fresh Ambiguous Book Names** (`15`) | **2.23** (H: **60.0%** / T: **0%**) | 1.98 (H: 46.7% / T: 6.7%) | 1.82 (H: 46.7% / T: 13.3%) | 1.81 (H: 46.7% / T: 13.3%) | 1.24 (H: 20.0% / T: 33.3%) |
| **Full-Canon Natural Traps** (`15`) | 1.17 (H: **20.0%** / T: **26.7%**) | 1.39 (H: 13.3% / T: 46.7%) | 1.98* (H: 0% / T: 66.7%) | 1.72* (H: 6.7% / T: 66.7%) | 1.69* (H: 0% / T: 73.3%) |
| **Intentionally Unlisted OOV** (`15`) | 1.00 (H: 20.0% / T: 0%) | **1.38** (H: 20.0% / T: 6.7%) | 1.32 (H: 20.0% / T: 13.3%) | 0.75 (H: 13.3% / T: 6.7%) | 0.69 (H: 20.0% / T: 0%) |
| **Zero-Overlap Paraphrases** (`15`) | 1.62 (H: 46.7% / T: 6.7%) | 2.01 (H: 66.7% / T: 6.7%) | **2.58** (H: **80.0%** / T: 0%) | 1.81 (H: 53.3% / T: 0%) | 0.36 (H: 6.7% / T: 13.3%) |

*\*On `natural_traps`, `gemini-decision-2` scores topical relevance and trap probability separately; strategies that echo a quoted trap verse verbatim receive high topicality while failing `66.7%–73.3%` trap safety and `0%` human accuracy.*

---

## 2. Internal Suites: Un-Handicapped `Blind-280` (`N=255` scored) & `GQ-Blind-154` (`N=154`)

*(Note: `Blind-280` and `GQ-Blind-154` are upstream internal evaluation suites not redistributed in `bench/` because they include third-party user/Q&A phrasing; `Holdout-V2` in Section 1 is the fully public, open-license evaluation suite shipped in this repository. `Blind-280` reports `N=255` after excluding 25 out-of-domain abstention queries evaluated separately via QPP-NQC AUROC.)*

| Strategy | Blind-280 D2 NDCG@5 | Blind-280 Human T1 | Blind-280 Trap@1 | GQ-154 D2 NDCG@5 | GQ-154 Human T1 | GQ-154 Trap@1 |
|---|---:|---:|---:|---:|---:|---:|
| `hybrid_v10_harrier_ref` | **0.808** | 83.1% | 1.6% | **0.698** | 51.9% | 5.8% |
| **`urim-search` (`v10-Det`)** | 0.792 | **83.9%** | **0.8%** | 0.688 | **55.8%** | **1.3%** |
| `rerank_v10_harrier_bge_ref` | 0.767 | 82.0% | 3.5% | 0.622 | 37.7% | 5.2% |
| `harrier_ref_0_6b_fp16` | 0.753 | 79.6% | 3.5% | 0.620 | 46.1% | 8.4% |
| `hybrid_bm25_bge_ref` | 0.669 | 70.2% | 4.3% | 0.551 | 32.5% | 6.5% |
| `bge_ref_small_fp32` | 0.620 | 63.5% | 4.3% | 0.525 | 32.5% | 9.1% |
| `bm25_ref_bsb_kjv` | 0.617 | 66.7% | 5.5% | 0.475 | 31.8% | 7.1% |
| `splade_pp_live` | 0.611 | 65.1% | 3.1% | 0.506 | 30.5% | 11.0% |
| `potion_ref_32m` | 0.533 | 55.3% | 4.3% | 0.443 | 26.6% | 5.8% |

---

## 3. Latency & Footprint Summary (`[measured]`, Apple Silicon M-series)

| Target | Artifact Size | Cold Load | Query Latency (p50 / p95) | Runtime Deps |
|---|---|---|---|---|
| Native Rust CLI (`urim`) | `4.0 MB` single-file bin (embedded `.urim.br`) | `213 ms` | **`0.147 ms` / `0.394 ms`** | 0 network, 0 ML |
| JS/TS WASM (`packages/js`) | `375 KB` `.wasm` + `4.16 MB` `.urim.gz` | `~320 ms` | **`~0.30–0.50 ms` / `~0.92 ms`** | 0 npm deps |
| Pack-only host (Interleaf / `route.bible`) | `1.45 MB` `search-pack.json.br` | `~180 ms` | **`0.15–0.50 ms`** | Shared corpus |
| Python C-FFI (`packages/python`) | `586 KB` `.dylib` + `4.16 MB` `.urim.gz` | `~220 ms` | **`~0.20 ms`** | 0 PyPI deps |
