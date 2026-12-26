# Architecture: How `urim-search` Works

`urim-search` is a **100% deterministic, zero-ML, single-source Rust** retrieval engine (`crates/urim-search/src/engine.rs`) engineered to fit in a browser tab, mobile app, Cloudflare Worker, or CLI binary while matching or beating `0.6B`-parameter GPU neural search models on real-world Scripture retrieval and proof-text safety.

This guide walks through every stage of query execution and the memory architecture that keeps latency under `0.5 ms` in WebAssembly (`0.15 ms` native).

---

## 1. Flat-Arena Memory Layout (No Pointer-Chasing)

Traditional inverted indexes allocate tens of thousands of heap `Vec<Posting>` and `String` objects, causing severe fragmentation and WASM memory bloat. `urim-search` compacts both the loaded pack (`FlatSearchPack`) and compiled runtime index (`ScriptureSearchEngine`) into **contiguous flat arenas**:

- **`norm_text_pool` & `norm_q_pool`:** Single concatenated UTF-8 strings holding normalized BSB text and distilled query hints; each verse stores only `(u32 offset, u16 len)`.
- **`postings_pool` (`Vec<PostingEntry>`):** Impact-sorted WAND posting slices packed contiguously; each term entry stores `(u32 offset, u32 len, f32 max_impact)`.
- **`dense_packs_pool` (`Vec<u8>`):** High-frequency terms (`df >= 450`, e.g., *lord*, *god*, *love*, *heart*) pack into O(1) dense lookup bytes (`1 byte/verse`: 6-bit quantized weight + 2-bit channel/coverage flags) instead of sparse lists.
- **`SearchScratch`:** Generation-stamped (`doc_gen`, `slot_gen`, `label_gen`) reusable scratch buffers so each query executes with **zero `O(N)` array clears** across `31,086` verses.

Result: `31,086` verses, `15,129` indexed terms, and `1,068,333` postings compile in `~210 ms` from compressed bundle and query in **`0.147 ms` p50 native / `~0.50 ms` p50 WASM**.

---

## 2. Stage 1 — Query Normalization, Book Hints & Safe Typo Snapping

1. **Inline Reference & Book Hint Parsing (`extract_book_hint`):**
   - Recognizes explicit citations anywhere in a natural question: `"Explain the shepherd imagery (Psalm 23:1)"`, `"What does Romans 8:28-29 teach?"`, `"first corinthians 13 love is patient"`.
   - **Structural Common-English Book Disambiguation (`v10-Det`):** Book names that are also common English nouns (`mark`, `acts`, `job`, `kings`, `numbers`, `judges`, `chronicles`) at word position `0` are **never** stripped as book filters unless:
     - bare (`"job"` alone),
     - accompanied by a chapter/verse number (`"job 38"`), or
     - preceded by an explicit preposition (`"in job"`, `"book of acts"`).
     This prevents false hijacks on *"job layoff"*, *"job burnout"*, *"mark my words"*, *"acts of the flesh"*, and *"judges who take bribes"* without brittle keyword whitelists.
2. **Morphological & Edge-Anchored Typo Snapping (`snap_token`):**
   - Uses length- and first-letter-bucketed Damerau-Levenshtein distance (`d <= 2`).
   - **Suffix Safety Guard (`v10-Det`):** Blocks stripping productive English abstract suffixes (`-archy`, `-cracy`, `-ology`, `-phobia`, `-pathy`, `-graphy`, `-metry`, `-ism`, `-cide`) and requires `d == 2` snaps to share either the first 2 bytes or both outer edge bytes. This blocks false snaps like `lottery -> letter` and `patriarchy -> patriarch` while preserving genuine typos like `shepard -> shepherd` and `forgivness -> forgiveness`.
3. **Evaluative Question Detection (`is_evaluative_question`):**
   - Detects normative/theological question frames (`should ...`, `is it ...`, `can a ...`, `was jesus ...`, `does the bible ...`, trailing `?`) used later by Context Guard to separate *asking whether a claim is true* from *looking up a verbatim quote*.

---

## 3. Stage 2 — 10-Channel WAND-Unified Candidate Recall

All lexical, cross-translation, topical, entity, and offline sparse-expansion signals compile into a single unified inverted index (`unified`) with per-channel weights:

| Channel | Source | Purpose |
|---|---|---|
| `CHAN_BSB` | Verbatim BSB text (BM25F, `b = 0.22`) | Primary modern English lexical match |
| `CHAN_KJV` | Corpus-intrinsic KJV-only diff stems | Catches archaic queries (*begotten*, *charity*, *longsuffering*) even when returning BSB |
| `CHAN_TOPIC` | Demand-denoised OpenBible topics + OOV bridges | Maps topical & modern concepts (*lottery*, *patriarchy*, *anxiety*, *trinity*) to canonical anchors |
| `CHAN_GOLD` | Curated doctrinal/pastoral anchor terms | High-precision canonical proof-texts |
| `CHAN_CORE_T` / `CHAN_CORE_Q` | Distilled pastoral question & topic templates | Natural-language pastoral phrasing |
| `CHAN_ENT_EV` | Biblical people, places & events (`ENT_EV_W = 0.95`) | Boosts direct `who/what/where is` lookups |
| `CHAN_NAVES` | Nave's Topical Bible (`NAVES_W = 0.90`) | Classical theological headwords |
| `CHAN_SPARSE` | Offline stem-aligned `SPLADE++` unigrams (`1.05`) | Bridges paraphrases without running neural weights at runtime |
| `sparse_pair_map` | Offline unordered window-2 concept pairs (`0.72`) | Captures multi-word biblical idioms |

Terms are scored with **IDF-weighted slot coverage (`idf^1.35`)**, synonym group expansion (`DEFAULT_SYNONYM_GROUPS` + `pack.syn`, including the cross-translation Hebrew *kûn* `H3559` bridge), and WAND impact upper bounds keeping top `TOP_K = 96` candidates.

---

## 4. Stage 3 — Pericope Diffusion, Phrase Bonus & Adaptive Prior

For each of the top 96 candidates:

1. **Same-Chapter Pericope Diffusion (`±2`, expanding to `±3` for `>= 4` query slots):**
   - Many biblical teachings span 2–3 adjacent verses (e.g., a question in verse `v-1` and Jesus's answer in verse `v`).
   - Neighbors in the same chapter contribute decayed score (`0.16` at `±1`, `0.08` at `±2`, `0.045` at `±3`) boosted `1.65×` when the neighbor supplies **missing query slots** not matched in the anchor verse.
2. **BSB + KJV Exact Phrase Bigram Bonus:**
   - Checks contiguous bigrams against normalized BSB text, KJV text (for top-scoring candidates), and distilled query hints.
   - **Trap Phrase Suppression (`v10-Det`):** On evaluative questions (`is_eval_q`), exact phrase bonuses are suppressed on verses flagged by Context Guard (`bad_speaker || trap_risk >= 0.70`), preventing quoted misconceptions from riding a `+88%` phrase bonus above actual biblical teaching.
3. **Query-Specificity-Adaptive Prominence Prior:**
   - Short, broad queries (`"love"`, `"forgiveness"`) lean gently on canonical salience (`pop` + `prom`, `PRIOR_FLOOR = 0.24`).
   - Long, specific deep-tail queries smoothly decay the prior floor down to `0.06` so obscure literal verses always win when matched cleanly.

---

## 5. Stage 4 — Full-Canon Context Guard (`cg`)

A unique failure mode of Scripture search is the **flawed-speaker trap**: the Bible faithfully records false, rebellious, or rebuked statements by Satan (*"All these I will give You if You bow down"*), Job's wife (*"Curse God and die!"*), Job's rebuked friends (*"Who, being innocent, has ever perished?"*), idolaters, scoffers (*"Let us eat and drink, for tomorrow we die"*), and mocking Pharisees (*"No prophet comes out of Galilee"*).

Standard lexical and dense neural retrievers rank these verses `#1` whenever a user asks *"Should a suffering person curse God and die?"* or *"Does God punish innocent people?"*.

`urim-search` encodes a **fixed 1-byte/verse `cg` vector (`31,086` bytes, 0 extra structural overhead)** across all 66 books:
- **Bit 0 (`bad_speaker`):** `1` if the quoted claim is spoken by a rebuked/opponent/false speaker (`800` verses across the canon).
- **Bits 1–7 (`trap_risk`):** 7-bit quantized standalone proof-text distortion risk (`0.00..1.00`; `1,135` verses with `risk >= 0.70`).

At query time:
```text
verbatim_quote_exempt = !is_eval_q && content_phrase_hits >= 1 && phrase_hits >= 2
if has_context_guard && !verbatim_quote_exempt && (risk >= 0.45 || bad_speaker):
    g_scale = 0.72 + 0.28 * prior_alpha
    penalty = (risk >= 0.45 ? (risk - 0.30) * 0.55 : 0.0) + (bad_speaker ? 0.36 : 0.0)
    floor   = (is_eval_q && (bad_speaker || risk >= 0.75)) ? 0.24 : 0.32
    score  *= max(floor, 1.0 - penalty * g_scale)
```

Result on virgin full-canon traps (`Holdout-V2`): **HardTrap@1 drops from `73.3%` (`Harrier-0.6B`) and `66.7%` (`BM25`) down to `26.7%`**, and on `Blind-280` drops to **`0.0%`**, while verbatim quote lookups (`"being innocent has ever perished"`) still return `JOB.4.7` at `#1`.

---

## 6. Stage 5 — Typed Echo Cross-References & QPP-NQC Confidence

1. **Typed Echo Cross-Reference Propagation (`xr`):** The top 6 anchor candidates propagate `XREF_W = 0.12` decayed support along canonical OpenBible cross-reference edges (`pack.xr`) to corroborating candidates already in the top 96 pool.
2. **Near-Tie Salience Tie-Breaking:** Candidates within `88%` of the `#1` score receive a gentle canonical prominence nudge.
3. **Zero-ML Query Performance Prediction (`QPP-NQC` Confidence):**
   Computes a calibrated abstention confidence score from score peakiness (`top1 / background_mean`), weighted slot coverage, exact phrase hits, and OOV ratio — cleanly separating genuine biblical queries from out-of-domain queries (`"kubernetes terraform container"`, `AUROC = 0.818` on `Blind-280`).
