# Distillation & Verification Pipeline (`pipeline/`)

`urim-search` runs with **zero machine learning at runtime** by distilling linguistic, topical, sparse-expansion, and speaker-context knowledge offline into `SearchPackV3` (`1.45 MB` brotli-11).

This folder ships the verification harness, bundle packager, judge prompts, systematic OOV lexicon, and Context Guard re-grading runner for `data/search-pack.json.br` and `data/urim-bundle.urim.{br,gz}`.

> **Scope note:** `pipeline/distill_pack.mjs` operates on a base `SearchPackV3` (defaulting to `data/search-pack.json.br`) to reproduce and re-quantize the full-canon 9,552-verse Context Guard (`cg`) pass, run the Holdout-V2 Jaccard leak check, and verify the cross-translation Hebrew *kûn* (`H3559`) bridge. The base OpenBible/Nave's/SPLADE++ ingestion tables are already materialized in `data/search-pack.json.br`; the exact judge prompts (`pipeline/prompts/*.txt`) and 294-concept OOV lexicon (`pipeline/oov_lexicon.json`) are checked in verbatim for full auditability.

## Inputs (`pipeline/sources.json`)

| Source | License | Role |
|---|---|---|
| Berean Standard Bible (BSB) | CC0 1.0 (Public Domain) | Primary modern English text (31,086 verses) |
| King James Version (1769) | Public Domain | Archaic phrasing recall channel (`CHAN_KJV`) |
| OpenBible.info Topics & Cross-References | CC-BY 4.0 | Topical anchors (`pack.topics`) & Echo xrefs (`pack.xr`) |
| Nave's Topical Bible (1896) | Public Domain | Classical topical headwords |
| Systematic OOV Concept Lexicon (`oov_lexicon.json`) | MIT | 294 post-biblical & systematic-theology concept mappings |
| Offline sparse teacher (`naver/splade-v3`) | CC-BY-NC-SA 4.0 | Stem-aligned sparse unigrams (`pack.sp`) & pairs (`pack.bi`); see `THIRD_PARTY_NOTICES.md` for commercial/non-NC notes |

## Commands

```bash
# 1. Verify shipped pack alignment, Context Guard coverage, and SHA-256 identity
bun pipeline/verify_pack.mjs

# 2. Dry-run Context Guard cache status & Holdout-V2 zero-leakage shield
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
- [`topic_denoise.txt`](./prompts/topic_denoise.txt) — Leak-checked, anchor-preserving H1 OpenBible topic denoising specification
- [`oov_bridge.txt`](./prompts/oov_bridge.txt) — Modern & theological English OOV concept bridging specification
