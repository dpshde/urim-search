---
name: urim-search
description: >-
  Integrate, query, debug, and extend `urim-search` — an offline, portable, zero-ML
  deterministic Scripture search engine (Rust, WASM/JS, Python, C-FFI, Blood, CLI, and
  offline stdio MCP `urim mcp`). Use when adding offline Bible search to an app, inspecting
  ranking/Context Guard decisions with `explain`, migrating a repo to consume `urim-search`,
  or reproducing `SearchPackV3` / `UrimBundleV1` packs.
---

# Urim Search Agent Skill

`urim-search` provides sub-millisecond, zero-ML offline Scripture search over 31,086 canonical verses (BSB CC0 + KJV Public Domain) with full-canon Context Guard trap suppression and glass-box `explain()` diagnostics.

## 1. Choose the Right Integration Mode

1. **Zero-setup consumer (most apps):** Use `UrimBundleV1` (`urim-bundle.urim.gz` or `.urim.br`), which bundles pre-aligned verbatim BSB + KJV text + `SearchPackV3` so verse indices can never drift:
   - **JS/TS (`npm i urim-search`):**
     ```ts
     import { createSearch } from "urim-search";
     const urim = await createSearch();
     const res = urim.query("is it a sin to play the lottery", { limit: 5 });
     ```
   - **Rust (`cargo add urim-search`):** `Engine::from_bundle_str(&utf8)?.search(query, &SearchOptions::default())`
   - **Python (`pip install urim-search`):** `from urim_search import create_search; create_search().search(query, limit=5)`
   - **Blood (`urim_search`):** Zero-capability `caps: []` package at repo root (`package.blood`) + `urim_search_cabi` (`blood/cabi`).
2. **Bring-your-own-corpus host (e.g., Interleaf, `route.bible`):** If the host already bundles verbatim BSB/KJV text, load only `data/search-pack.json.br` (`1.45 MB`) via `createSearchFromPack({ corpus, pack })` or `ScriptureSearchEngine::build_from_flat(&verses, Some(&pack))`.
3. **Agent / Tool-calling via Offline Stdio MCP:** Launch `urim mcp` (zero network, zero API keys). Tools:
   - `urim_search` — `{ query, limit?, translation?, ignoreBookHint? }`
   - `urim_explain` — glass-box token, synonym, OOV, confidence, and Context Guard trace
   - `urim_info` — verse count, pack version, Context Guard status, `packSha256`
   - `urim_books` — 85-book USFM catalog & aliases

## 2. Interpreting Results Safely

- **QPP-NQC `confidence`:** Higher means stronger genuine biblical match (`>= 5.0` high, `2.2–5.0` medium, `< 2.2` low/out-of-domain). Use `confidence < 2.2` to abstain or escalate to an optional hybrid neural retriever.
- **Context Guard (`explain().results[i].contextGuard`):** `urim-search` grades all 9,552 quoted-speech verses across all 66 books (`badSpeaker` + `trapRisk`). On evaluative questions (`"should a suffering person curse god and die"`), rebuked/flawed-speaker quotes are suppressed automatically; on literal quote lookups (`"being innocent has ever perished"`), verbatim lookup remains exempt.
- **KJV Archaic Support:** Queries using archaic KJV vocabulary (*begotten*, *charity*, *longsuffering*) match automatically even when `translation: "BSB"`. Pass `translation: "KJV"` to render KJV verse text.

## 3. Debugging Any Query

Always run `urim explain "<query>"` (or `urim.explain(query)`) before guessing why a verse ranked where it did. Inspect:
- `evaluativeQuestion`, `bookHint`, `chapterHint`, `verseHint`, `snapped`
- `tokens[]` (`raw`, `stem`, `inCorpusVocab`, `inPackIndex`, `synonyms`)
- `results[].contextGuard` (`badSpeaker`, `trapRisk`) and `results[].matched` (`bsb`, `kjv`, `packOrBridge`)

## 4. Modifying Core or Rebuilding Packs

1. Edit logic **only** in `crates/urim-search` (and mirror into `blood/lib` to maintain 56/56 Blood parity). Never duplicate ranking in JS or Python.
2. Run `mise run sync && mise run check` to rebuild WASM/FFI/CLI, sync all mirrors + `llms-full.txt` + `.well-known/agent-skills/index.json` digests, and verify 56/56 golden parity.
3. Never tune against `bench/holdout-v2.json`. Measure changes on `bun bench/eval_holdout_v2.mjs` only after freezing structural fixes.
