# Third-Party Notices & Data Provenance

`urim-search` source code (`crates/`, `packages/`, `pipeline/`, `bench/`, `scripts/`, `blood/`) is licensed under the **MIT License** ([LICENSE](./LICENSE)).

Starting in `v0.2.0`, the shipped search artifacts (`data/urim-bundle.urim.br` and derived `urim-bundle.urim.gz` / `search-pack.json.br`) are **100% strictly permissive and commercially usable** — combining only Public Domain / CC0 Scripture & classical texts, MIT systematic OOV mappings, and CC-BY 4.0 OpenBible topical/cross-reference signals (with zero Non-Commercial `CC-BY-NC-SA` tables).

## 1. Berean Standard Bible (BSB) — Public Domain (CC0 1.0)
- **Source:** `https://berean.bible`
- **License:** Dedicated to the Public Domain (CC0 1.0 Universal, effective April 30, 2023).
- **Preferred Attribution:**
  > The Holy Bible, Berean Standard Bible, BSB is produced in cooperation with Bible Hub, Discovery Bible, OpenBible.com, and the Berean Bible Translation Committee. This text of God's Word has been dedicated to the public domain.
- **Usage in `urim-search`:** Verbatim BSB verse text is included in `UrimBundleV1` (`urim-bundle.urim.{br,gz}`) and indexed for BM25F, dual-translation diffing, and offline distillation.

## 2. King James Version (KJV) — Public Domain
- **Source:** 1769 Oxford Standard Text (Project Gutenberg #10; Public Domain worldwide outside UK Crown Letters Patent).
- **Usage in `urim-search`:** Verbatim KJV verse text is included in `UrimBundleV1` (`urim-bundle.urim.{br,gz}`) and indexed via the corpus-intrinsic KJV-diff channel so archaic wording (e.g., *begotten*, *longsuffering*, *charity*) matches seamlessly even when displaying BSB.

## 3. OpenBible.info Topical Bible & Cross-References — CC-BY 4.0
- **Source:** OpenBible.info (`https://www.openbible.info/topics/`, `https://www.openbible.info/labs/cross-references/`)
- **License:** Creative Commons Attribution 4.0 International (`CC-BY 4.0`, `https://creativecommons.org/licenses/by/4.0/`).
- **Modifications:** Topical relevance lists were demand-denoised, cross-checked against canonical anchors, and quantized into `SearchPackV3` sparse postings (`topics`, `xr`).

## 4. Historical Public-Domain Evaluation & Classical Texts
- **Heidelberg Catechism (1563):** Public Domain (English translation used in `bench/holdout-v2.json` for zero-human-touch theological Q&A evaluation).
- **Nave's Topical Bible (1896, Orville J. Nave, CCEL):** Public Domain (topical headwords distilled into `SearchPackV3`).

## 5. Optional Sparse Expansion Slots (`pack.sp` / `pack.bi`)
- The `SearchPackV3` wire format retains optional `sp` and `bi` slots (`[]` in shipped `v0.2.0` artifacts). Earlier `v0.1.x` releases populated those optional fields offline with `naver/splade-v3` (`CC-BY-NC-SA 4.0`); `v0.2.0` removed those tables so default releases have zero Non-Commercial license constraints (cutting compressed pack size by 45% with identical `Holdout-V2` MRR and trap safety). Custom deployments may optionally populate `sp`/`bi` with any Apache-2.0 sparse teacher.
