# Reproducible Distillation Pipeline (`pipeline/`)

`urim-search` runs with **zero machine learning at runtime**, yet achieves higher real-world Bible Q&A accuracy and 4–6× lower proof-text trap rates than 0.6B-parameter neural embedding models by **distilling linguistic, topical, and speaker-context knowledge offline** into `SearchPackV3` (`1.45 MB` brotli-11).

This folder contains everything required to verify, audit, and recreate `data/search-pack.json.br` and `data/urim-bundle.urim.{br,gz}` from openly licensed inputs.

## Inputs (`pipeline/sources.json`)

| Source | License | Role |
|---|---|---|
| Berean Standard Bible (BSB) | CC0 1.0 (Public Domain) | Primary modern English text (31,086 verses) |
| King James Version (1769) | Public Domain | Archaic phrasing recall channel (`CHAN_KJV`) |
| OpenBible.info Topics & Cross-References | CC-BY 4.0 | Topical anchors (`pack.topics`) & Echo xrefs (`pack.xr`) |
| Nave's Topical Bible (1896) | Public Domain | Classical topical headwords |
| Systematic OOV Concept Lexicon (`oov_lexicon.json`) | MIT | ~294 post-biblical & systematic-theology concept mappings |
| Offline sparse teacher (`naver/splade-v3`) | Open weights | Stem-aligned sparse unigrams (`pack.sp`) & pairs (`pack.bi`) |

## Commands

```bash
# 1. Verify shipped pack alignment, Context Guard coverage, and SHA-256 identity
bun pipeline/verify_pack.mjs

# 2. Dry-run the distillation pipeline & zero-leakage shield
bun pipeline/distill_pack.mjs --judge=cached --dry-run

# 3. Re-grade full-canon quoted speech with Gemini Decisions API v2 (~$0.29 total)
GEMINI_API_KEY=... bun pipeline/distill_pack.mjs --judge=gemini

# 4. Or re-grade 100% locally with any OpenAI-compatible server (Ollama, vLLM, llama.cpp)
OPENAI_BASE_URL=http://127.0.0.1:11434/v1 OPENAI_MODEL=qwen2.5:14b \
  bun pipeline/distill_pack.mjs --judge=openai-compat

# 5. Repackage pre-aligned URIM1 bundle (.br + .gz) & SHA-256 checksums
bun pipeline/build_bundle.mjs --corpus path/to/bsb_kjv.tsv --pack pipeline/work/search-pack.distilled.json
```

## Exact Judge Prompts

All distillation prompts are checked in verbatim under `pipeline/prompts/`:
- [`context_guard.txt`](./prompts/context_guard.txt) — Full-canon 9,552 quoted-speech verse grading (`badSpeaker` + `trapRisk`)
- [`topic_denoise.txt`](./prompts/topic_denoise.txt) — Leak-checked, anchor-preserving H1 OpenBible topic denoising
- [`oov_bridge.txt`](./prompts/oov_bridge.txt) — Modern & theological English OOV concept bridging
