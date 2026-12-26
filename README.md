# Urim Search

**Offline, portable, deterministic Scripture search.**  
Zero ML at runtime. Zero external dependencies in core. Sub-millisecond latency (`0.15 ms` native, `0.50 ms` WASM). Fits in a `1.45 MB` pack (or a `3.18 MB` self-contained bundle including verbatim BSB + KJV text).

> Named for the *Urim* (Exodus 28:30) — a carried, zero-infrastructure instrument of light and discernment.

`urim-search` is the single open-source home for:
- **Packages:** Rust (`crates/urim-search`), JS/TS WebAssembly (`packages/js`), Python C-FFI (`packages/python`), C ABI (`crates/urim-ffi`), pure Blood (`package.blood` + `blood/cabi`), and standalone CLI + offline stdio MCP (`urim mcp`).
- **Agent-Ready Discovery:** [`llms.txt`](./llms.txt), [`llms-full.txt`](./llms-full.txt), [`AGENTS.md`](./AGENTS.md), [`skills/urim-search/SKILL.md`](./skills/urim-search/SKILL.md), [`.well-known/agent-skills/index.json`](./.well-known/agent-skills/index.json), and [`server.json`](./server.json) (`urim mcp`).
- **Prebuilt Open Artifacts:** `data/urim-bundle.urim.{br,gz}` (pre-aligned BSB CC0 + KJV PD + `SearchPackV3`) and `data/search-pack.json.br` (for apps that already ship Bible text).
- **Full Transparency & Reproducibility:** Glass-box `explain()` traces, deep architecture docs (`docs/`), complete offline distillation pipeline (`pipeline/`), and leak-free public benchmarks (`bench/`).

---

## Quick Start (3 Lines, Zero Setup)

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

let bundle = std::fs::read_to_string("data/urim-bundle.urim")?;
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

Runs with `caps: []`, zero `std.Unsafe`, `352.4 KB` 0-import WASM (`4.2 ms` cold load, `0.213–0.270 ms` p50), and verified `56/56` exact parity with Rust (`./blood/run-compare.sh`, [`blood/BENCHMARK_REPORT.md`](./blood/BENCHMARK_REPORT.md)).

### Standalone CLI & Offline Stdio MCP

```bash
urim "is it a sin to play the lottery"
urim explain "should a suffering person curse god and die"
urim mcp   # offline JSON-RPC 2.0 MCP server (urim_search, urim_explain, urim_info, urim_books)
urim info
urim bench
```

---

## How Urim Search Works

Most modern semantic search engines ship a `170 MB–1.2 GB` neural encoder, pay `8–68 ms` per query on a GPU, and still fall for **proof-text traps** (quoting Satan, Job's rebuked friends, or mocking accusers verbatim when a user asks an evaluative question).

`urim-search` takes the opposite approach: **distill linguistic, topical, sparse-expansion, and speaker-context knowledge once offline into a compact `1.45 MB` pack (`SearchPackV3`), then execute a deterministic, inspectable `#![forbid(unsafe_code)]` Rust retrieval engine in `< 0.5 ms` completely offline.**

```mermaid
flowchart LR
    Q["User Query"] --> S1["1. Normalize & Safe Parse\n• Inline Book Ch:V extraction\n• Common-English book guard\n• Suffix-safe typo snapping\n• Evaluative question detector"]
    S1 --> S2["2. Multi-Channel WAND Recall\n• BM25F BSB + KJV-diff channel\n• Denoised OpenBible topics\n• Offline SPLADE++ terms & pairs\n• Entities, Nave's & OOV bridges"]
    S2 --> S3["3. Context & Structure\n• Same-chapter ±3 pericope lift\n• Exact BSB/KJV phrase bonus\n• Adaptive prominence prior"]
    S3 --> S4["4. Full-Canon Context Guard\n• 9,552 quoted verses graded\n• Suppresses flawed speakers &\n  irony traps on eval questions\n• Preserves verbatim quote lookups"]
    S4 --> S5["5. Echo Xrefs & QPP-NQC\n• Cross-reference propagation\n• Salience near-tie breaker\n• Zero-ML abstention confidence"]
    S5 --> OUT["Ranked Verses + Confidence\n(0.15 ms native / 0.50 ms WASM)"]
```

### See Inside Any Query (`urim explain`)

Every binding exposes `explain(query)` so anyone can inspect *why* a verse ranked where it did:

```text
$ urim explain "should a suffering person curse god and die" --limit 3
=== Urim Explain (0.47 ms) ===
  query:       "should a suffering person curse god and die"
  mode:        evaluative_question=true | bare_book=false | confidence=2.160 (low)
  tokens:
    - suffering  stem=suffering  corpus=true  pack=true  syn=[suffer, trial, tribulation, affliction, ...]
    - curse      stem=curs       corpus=true  pack=true  syn=[-]
    - god        stem=god        corpus=true  pack=true  syn=[-]
    - die        stem=die        corpus=true  pack=true  syn=[dead, death, perish, grav]
  results:
    1. ROM.5.3    score=22.45  cg=clean  "Not only that, but we also rejoice in our sufferings..."
    2. EZK.18.20  score=21.93  cg=clean  "The soul who sins is the one who will die..."
    3. 1PE.3.18   score=21.80  cg=clean  "For Christ also suffered for sins once for all..."
```

Notice what *didn't* rank `#1`: **Job 2:9** (*"Curse God and die!"* — spoken by Job's grieving wife and rebuked in 2:10). Because `evaluative_question=true`, Context Guard suppresses the flagged trap verse even though `"curse god and die"` matches verbatim, whereas typing the literal quote `"curse god and die"` without an evaluative question frame still retrieves `JOB.2.9` for study!

Read the full mathematical & systems walkthrough in [`docs/architecture.md`](./docs/architecture.md).

---

## Honest Benchmarks (Un-Handicapped & Zero-Touch `Holdout-V2`)

Every comparator below was **un-handicapped** by indexing `"<Book Name> <Ch>:<V> — <BSB text>"` headers alongside verse text, and evaluated with **zero unjudged Top-5 bias (`unj=0`)** across complete-pool `gemini-decision-2` judging plus pure human/objective ground truth (`Human T1`, `HardTrap@1`). `urim-search` (`v10-Det`) was **strictly frozen before running `Holdout-V2`** (`150` virgin queries in [`bench/holdout-v2.json`](./bench/holdout-v2.json)).

| Strategy | Footprint / p50 | Holdout-V2 Human T1 | Holdout-V2 D2 NDCG@5 | Holdout-V2 Trap@1 / HardTrap | Blind-280 D2 NDCG@5 / Trap@1 | GQ-154 Human T1 / Trap@1 |
|---|---|---:|---:|---:|---:|---:|
| **`urim-search` (`v10-Det`, 0-ML)** | **1.45 MB / 0.15ms CPU (0.50ms WASM)** | **42.0%** | 0.599 | **4.7%** / **26.7%** | 0.792 / **0.8%** | **55.8%** / **1.3%** |
| `hybrid` (`urim-search` + Harrier-0.6B) | 1,250 MB / ~19ms GPU | 41.3% | **0.645** | 8.0% / 40.0% | **0.808** / 1.6% | 51.9% / 5.8% |
| `Harrier-0.6B` (ref-prefixed, FP16) | 1,250 MB / 18.6ms GPU | 29.3% | 0.609 | 10.0% / 73.3% | 0.753 / 3.5% | 46.1% / 8.4% |
| `BGE-Reranker-Base` (cross-encoder) | 2,320 MB / 68.0ms GPU | 27.3% | 0.591 | 11.3% / 80.0% | 0.767 / 3.5% | 37.7% / 5.2% |
| `Hybrid BM25 + BGE-Small` (ref-prefixed) | 176 MB / ~8ms GPU | 28.0% | 0.515 | 9.3% / 73.3% | 0.669 / 4.3% | 32.5% / 6.5% |
| `BM25 BSB+KJV` (ref-prefixed, 0-ML) | 2.8 MB / 0.60ms CPU | 28.0% | 0.458 | 16.0% / 66.7% | 0.617 / 5.5% | 31.8% / 7.1% |
| `SPLADE++` (110M live neural) | 480 MB / 13.4ms GPU | 20.0% | 0.454 | 13.3% / 60.0% | 0.611 / 3.1% | 30.5% / 11.0% |
| `BGE-Small` (33M dense, ref-prefixed) | 173 MB / 7.5ms GPU | 24.7% | 0.453 | 12.7% / 60.0% | 0.620 / 4.3% | 32.5% / 9.1% |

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
| [`crates/urim-cli`](./crates/urim-cli) | Standalone `urim` CLI (`845 KB`, built-in `.br`/`.gz` bundle loader + offline `urim mcp` server) |
| [`package.blood`](./package.blood) / [`blood/`](./blood/BENCHMARK_REPORT.md) | Pure `caps: []`, zero-`std.Unsafe` Blood library (`urim_search`) + `urim_search_cabi` (`352 KB` 0-import WASM, `56/56` Rust parity) |
| [`llms.txt`](./llms.txt) / [`skills/`](./skills/urim-search/SKILL.md) | Agent-ready discovery (`llms-full.txt`, `SKILL.md`, `.well-known/agent-skills/index.json`, `AGENTS.md`, `server.json`) |
| [`packages/js`](./packages/js) | `npm` package `urim-search` (ESM + TS types, zero runtime npm deps) |
| [`packages/python`](./packages/python) | `PyPI` package `urim-search` (stdlib `ctypes` + `gzip`, zero runtime deps) |
| [`data/`](./data) | Prebuilt `search-pack.json.br` (`1.45 MB`), `urim-bundle.urim.br` (`3.18 MB`), `urim-bundle.urim.gz` (`4.16 MB`), `checksums.sha256` |
| [`pipeline/`](./pipeline) | 100% open-source distillation & bundle build pipeline (`sources.json`, prompts, OOV lexicon) |
| [`bench/`](./bench) | 56 golden parity vectors, sealed 150-query `Holdout-V2`, and un-handicapped baseline scripts |
| [`docs/architecture.md`](./docs/architecture.md) | Complete mathematical & systems walkthrough of the scoring engine |
| [`docs/pack-format.md`](./docs/pack-format.md) | Byte-for-byte `SearchPackV3` and `UrimBundleV1` (`URIM1`) format specification |
| [`docs/distillation.md`](./docs/distillation.md) | How to reproduce `SearchPackV3` from scratch (Gemini Decisions API v2 or local Ollama/vLLM) |
| [`docs/benchmarks.md`](./docs/benchmarks.md) | Complete 3-suite benchmark matrix, per-pillar breakdown & red-team lessons |
| [`docs/integration.md`](./docs/integration.md) | Integrating into Interleaf, `route.bible`, Cloudflare Workers, iOS/Swift, Go, and hybrid search |

---

## Recreate & Verify Everything Locally

```bash
mise run sync   # build WASM, C-FFI, CLI & sync all package mirrors
mise run check  # verify Rust (0 deps, forbid unsafe), WASM, Python FFI, CLI, 56 golden vectors & drift
mise run bench  # run golden latency + Holdout-V2 evaluation
```

## License & Provenance

- **Code (`crates/`, `packages/`, `pipeline/`, `bench/`, `scripts/`):** [MIT License](./LICENSE).
- **Bundled Scripture & Signals (`data/`):** Verbatim **Berean Standard Bible (CC0 1.0)**, **King James Version (Public Domain)**, **Nave's Topical Bible (Public Domain)**, and **OpenBible.info Topics & Cross-References (CC-BY 4.0)**. Full notices in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
