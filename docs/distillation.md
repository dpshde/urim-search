# Offline Distillation Guide (`docs/distillation.md`)

`urim-search` achieves neural-class Scripture retrieval with **zero runtime ML** by paying the semantic understanding cost **once offline** during pack compilation.

---

## Why Offline Distillation Beats Runtime Neural Search Here

The Bible is a **fixed, finite canon (`31,086` verses)**. Unlike web search over billions of mutating pages, Scripture's verses do not change every hour. That means:
- Running a `0.6B`-parameter neural transformer on every user keystroke wastes `1.2 GB` of RAM/disk and `15–68 ms` of GPU compute to re-derive relationships that are *static properties of the 31,086 verses*.
- Worse, dense bi-encoders blindly embed quoted opposition speech (*"Curse God and die"*, *"Let us eat and drink, for tomorrow we die"*) right next to user questions about those exact words.
- By grading speaker context, topic authority, and modern OOV bridges **once offline**, every client gets `0.11–0.25 ms` sub-millisecond search in `798 KB` — completely offline, 100% strictly permissive, with zero API keys and zero GPU.

---

## The Four Distillation Passes (`v10-Det`)

1. **Full-Canon Quoted-Speech Context Guard (`pack.cg`, `0` extra bytes):**
   - Scans every verse across all 66 books containing quotation marks (`"`, `“`, `”`, `‘`, `’`) — **9,552 verses** in BSB (zero cherry-picked chapters).
   - Supplies each verse with `±1` surrounding verse context to a judge (`pipeline/prompts/context_guard.txt`) outputting `badSpeaker ∈ [0, 1]` and `trapRisk ∈ [0, 3]`.
   - Quantizes into the fixed `31,086`-byte `cg` array (`800` `badSpeaker` flags, `1,135` high-risk `>= 0.70` flags).
   - **Measured cost via Gemini Decisions API v2:** `$0.2877` for all 9,552 verses.
2. **Leak-Checked, Anchor-Preserving `H1` OpenBible Topic Denoising:**
   - Applies a strict `Jaccard < 0.50` anti-leakage shield against protected evaluation sets (`bench/holdout-v2.json`).
   - Grades OpenBible candidate verses (`pipeline/prompts/topic_denoise.txt`), pruning noisy edges (`relevance < 0.75` or `trap >= 0.60`) while enforcing `Math.max(oldWeight, blended)` for verified canonical anchors (`relevance >= 2.25 && trap < 0.25`) so true rank-0 proof-texts are never demoted.
3. **Systematic Modern & Theological OOV Lexicon (`pipeline/oov_lexicon.json`):**
   - Covers `~294` modern English and systematic-theology terms absent verbatim from Bible translations (gambling/lottery/casino, mental health/ptsd/adhd/gaslighting, bioethics/ivf/contraception, substances/nicotine/opioids, career/layoff/unemployment, comparative theology).
   - Bridges each concept via plain biblical expansions + candidate union + judge verification (`pipeline/prompts/oov_bridge.txt`).
4. **Offline Sparse Expansion (`pack.sp` / `pack.bi`) & Cross-Translation Bridges:**
   - Stem-aligned `SPLADE++` unigram/bigram postings quantized to `u8` weights, plus cross-translation Hebrew/Greek lexical bridges (such as Hebrew *kûn* `H3559`: `establish`/`determine`/`direct`).

---

## Reproducing, Stripping NC Tables & Auditing Packs

`pipeline/fetch_sources.mjs` fetches and normalizes the open upstream sources (BSB CC0, KJV PD, OpenBible CC-BY 4.0, Nave's PD) into gitignored `pipeline/cache/`, and `pipeline/distill_pack.mjs` supports Context Guard re-grading, strictly permissive non-NC stripping (`--strip-nc`), and from-scratch open-source pack synthesis (`--from-sources`):

```bash
# Verify canonical data/urim-bundle.urim.br invariants & SHA-256 identity ($0)
bun pipeline/verify_pack.mjs

# Unpack raw UTF-8 corpus.tsv + diff-friendly search-pack.json into pipeline/work/
bun pipeline/build_bundle.mjs --unpack

# Fetch & normalize open upstream sources into gitignored pipeline/cache/
bun pipeline/fetch_sources.mjs --normalize

# Strip CC-BY-NC-SA 4.0 sparse tables (sp/bi) for strictly permissive deployments
bun pipeline/distill_pack.mjs --strip-nc

# Synthesize a 100% open/non-NC base pack from fetched sources (or re-grade Context Guard)
bun pipeline/distill_pack.mjs --from-sources --judge=cached

# Re-grade uncached verses with Gemini Decisions API v2 (~$0.29 full canon)
GEMINI_API_KEY=... bun pipeline/distill_pack.mjs --judge=gemini

# Re-grade 100% locally via Ollama, vLLM, or llama.cpp ($0, zero cloud)
OPENAI_BASE_URL=http://127.0.0.1:11434/v1 OPENAI_MODEL=qwen2.5:14b \
  bun pipeline/distill_pack.mjs --judge=openai-compat
```

See [`pipeline/sources.json`](../pipeline/sources.json) and [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) for full dataset provenance (100% strictly permissive `MIT + CC0 1.0 + PD + CC-BY 4.0` as of `v0.2.0`; optional `pack.sp`/`pack.bi` slots remain empty by default and may be populated with any Apache-2.0 sparse teacher).
