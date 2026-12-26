# Benchmarks & Anti-Cheating Evaluation (`bench/`)

`urim-search` enforces strict anti-overfitting and un-handicapped baseline rules across all public benchmarks:

1. **Zero Train/Test Contamination:** Every shipped pack version (`v10-Det`) was **frozen before evaluating** `bench/holdout-v2.json` (`150` virgin queries).
2. **Un-Handicapped Comparators:** Every lexical, sparse, dense, hybrid, and cross-encoder baseline indexes `"<Book Name> <Chapter>:<Verse> — <BSB text>"` headers alongside verse text so no neural model is artificially penalized on book-scoped queries.
3. **Zero Unjudged Top-5 Bias (`unj=0`):** LLM-as-judge evaluations pool and shuffle Top-5 outputs from every strategy and judge 100% of unique `(query, verse)` pairs blind alongside pure human/objective ground truth (`Human T1/T5/MRR`, `HardTrap@1`).
4. **Honest Boundaries:** `Holdout-V2` explicitly includes two pillars where 0-ML offline engines face structural limits (`unlisted_oov` and `zero_overlap_para`) so users see *both* where `urim-search` dominates and when to pair it with a dense reranker.

## Suites Included

- [`golden-vectors.json`](./golden-vectors.json): 56 deterministic parity vectors verifying identical ranking across Rust, WASM, C-FFI, Python, and CLI (`bun bench/verify_golden.mjs`).
- [`holdout-v2.json`](./holdout-v2.json): 150 zero-human-touch external queries across 6 pillars (`60` 1563 Heidelberg Catechism human Q&As, `30` auto hash-sampled low-overlap KJV→BSB deep-tail clauses, `15` intentionally unlisted modern OOV terms, `15` fresh ambiguous-book phrases, `15` natural-phrasing full-canon traps, `15` zero-overlap modern paraphrases).

## Run Locally

```bash
bun bench/verify_golden.mjs
bun bench/eval_holdout_v2.mjs
```

See [`docs/benchmarks.md`](../docs/benchmarks.md) for the complete 3-suite measured comparison matrix.
