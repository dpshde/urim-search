# Distillation, Provenance & Bundle Pipeline (`pipeline/`)

`urim-search` runs with **zero machine learning at runtime** by distilling linguistic, topical, sparse-expansion, and speaker-context knowledge offline into `SearchPackV3` (`1.45 MB` brotli-11).

### Single-Source Data Architecture
- **Committed in git:** Only the single canonical lossless archive [`data/urim-bundle.urim.br`](../data/urim-bundle.urim.br) (`3.10 MiB` — pre-aligned verbatim BSB CC0 + KJV PD + `SearchPackV3`) plus [`data/checksums.sha256`](../data/checksums.sha256).
- **Generated on demand (gitignored):**
  - `data/urim-bundle.urim.gz`, `data/search-pack.json.br`, and `packages/js/{urim_wasm.wasm,urim-bundle.urim.gz,search-pack.json.br}` — derived cleanly via `mise run sync` (and uploaded on GitHub Releases & npm).
  - `pipeline/work/{corpus.tsv,search-pack.json,bundle-header.json}` — plain UTF-8 unpacked on demand via `mise run data:unpack` (`~40 ms`).
  - `pipeline/cache/{raw,normalized}/` — raw third-party upstream downloads fetched on demand via `mise run pipeline:fetch` (never committed to git).

## Inputs (`pipeline/sources.json`)

| Source | License | Role |
|---|---|---|
| Berean Standard Bible (BSB) | CC0 1.0 (Public Domain) | Primary modern English text (31,086 verses) |
| King James Version (1769, Gutenberg #10) | Public Domain | Archaic phrasing recall channel (`CHAN_KJV`) |
| OpenBible.info Topics & Cross-References | CC-BY 4.0 | Topical anchors (`pack.topics`) & Echo xrefs (`pack.xr`) |
| Nave's Topical Bible (1896, CCEL) | Public Domain | Classical topical headwords |
| Systematic OOV Concept Lexicon (`oov_lexicon.json`) | MIT | 294 post-biblical & systematic-theology concept mappings |
| Offline sparse teacher (`naver/splade-v3`, optional) | CC-BY-NC-SA 4.0 | Stem-aligned sparse unigrams (`pack.sp`) & pairs (`pack.bi`); strip via `mise run pack:strip-nc` for strictly permissive provenance |

## Commands

```bash
# 1. Verify canonical data/urim-bundle.urim.br, Context Guard coverage & derived parity
bun pipeline/verify_pack.mjs

# 2. Unpack canonical bundle to raw UTF-8 TSV + diff-friendly JSON in pipeline/work/
bun pipeline/build_bundle.mjs --unpack

# 3. Derive gitignored data/urim-bundle.urim.gz & data/search-pack.json.br (incremental)
bun pipeline/build_bundle.mjs --derive

# 4. Fetch & normalize all open upstream inputs into gitignored pipeline/cache/
bun pipeline/fetch_sources.mjs --normalize
bun pipeline/fetch_sources.mjs --verify

# 5. Strip CC-BY-NC-SA 4.0 sparse tables (sp/bi) for strictly permissive deployments
bun pipeline/distill_pack.mjs --strip-nc

# 6. Synthesize a 100% open/non-NC base SearchPackV3 from fetched sources + oov_lexicon.json
bun pipeline/distill_pack.mjs --from-sources --judge=cached

# 7. Re-grade full-canon quoted speech with Gemini Decisions API v2 (~$0.29 total)
GEMINI_API_KEY=... bun pipeline/distill_pack.mjs --judge=gemini

# 8. Or re-grade 100% locally with any OpenAI-compatible server (Ollama, vLLM, llama.cpp)
OPENAI_BASE_URL=http://127.0.0.1:11434/v1 OPENAI_MODEL=qwen2.5:14b \
  bun pipeline/distill_pack.mjs --judge=openai-compat

# 9. Repackage pre-aligned URIM1 bundle (defaults to canonical corpus/pack when omitted)
bun pipeline/build_bundle.mjs --pack pipeline/work/search-pack.distilled.json --out-dir pipeline/work/out
```

## Exact Judge Prompts

All distillation prompts are checked in verbatim under `pipeline/prompts/`:
- [`context_guard.txt`](./prompts/context_guard.txt) — Full-canon quoted-speech verse grading (`badSpeaker` + `trapRisk`)
- [`topic_denoise.txt`](./prompts/topic_denoise.txt) — Leak-checked, anchor-preserving H1 OpenBible topic denoising specification
- [`oov_bridge.txt`](./prompts/oov_bridge.txt) — Modern & theological English OOV concept bridging specification
