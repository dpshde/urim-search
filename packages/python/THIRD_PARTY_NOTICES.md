# Third-Party Notices & Data Provenance

`urim-search` source code (`crates/`, `packages/`, `pipeline/`, `bench/`, `scripts/`, `blood/`) is licensed under the **MIT License** ([LICENSE](./LICENSE)).

The prebuilt search artifacts (`data/search-pack.json.br`, `data/urim-bundle.urim.br`, `data/urim-bundle.urim.gz`) combine verbatim public-domain/CC0 Scripture texts, CC-BY 4.0 topical/cross-reference signals, and offline-distilled sparse expansion weights. Review section 5 below if you require strictly commercial / non-NC provenance.

## 1. Berean Standard Bible (BSB) — Public Domain (CC0 1.0)
- **Source:** `https://berean.bible`
- **License:** Dedicated to the Public Domain (CC0 1.0 Universal, effective April 30, 2023).
- **Preferred Attribution:**
  > The Holy Bible, Berean Standard Bible, BSB is produced in cooperation with Bible Hub, Discovery Bible, OpenBible.com, and the Berean Bible Translation Committee. This text of God's Word has been dedicated to the public domain.
- **Usage in `urim-search`:** Verbatim BSB verse text is included in `urim-bundle.urim.{br,gz}` and indexed for BM25F, dual-translation diffing, and offline distillation.

## 2. King James Version (KJV) — Public Domain
- **Source:** 1769 Oxford Standard Text (Public Domain worldwide outside UK Crown Letters Patent).
- **Usage in `urim-search`:** Verbatim KJV verse text is included in `urim-bundle.urim.{br,gz}` and indexed via the corpus-intrinsic KJV-diff channel so archaic wording (e.g., *begotten*, *longsuffering*, *charity*) matches seamlessly even when displaying BSB.

## 3. OpenBible.info Topical Bible & Cross-References — CC-BY 4.0
- **Source:** OpenBible.info (`https://www.openbible.info/topics/`, `https://www.openbible.info/labs/cross-references/`)
- **License:** Creative Commons Attribution 4.0 International (`CC-BY 4.0`, `https://creativecommons.org/licenses/by/4.0/`).
- **Modifications:** Topical relevance lists were demand-denoised, cross-checked against canonical anchors, and quantized into `SearchPackV3` sparse postings (`topics`, `xr`).

## 4. Historical Public-Domain Evaluation & Classical Texts
- **Heidelberg Catechism (1563):** Public Domain (English translation used in `bench/holdout-v2.json` for zero-human-touch theological Q&A evaluation).
- **Nave's Topical Bible (1896, Orville J. Nave):** Public Domain (topical headwords distilled into `SearchPackV3`).

## 5. Offline Sparse Teacher (`naver/splade-v3`) & Distillation Signals
- **Source:** `naver/splade-v3` (`https://huggingface.co/naver/splade-v3`)
- **Upstream Model License:** **CC-BY-NC-SA 4.0** (Non-Commercial, Share-Alike).
- **Usage in `urim-search`:** Used strictly offline to generate the quantized stem-aligned sparse unigram (`pack.sp`) and window-2 pair (`pack.bi`) posting tables inside the shipped `SearchPackV3` (`data/search-pack.json.br` and `data/urim-bundle.urim.{br,gz}`). No model weights, copyrighted commentary prose, or third-party articles are bundled.
- **Commercial / Non-NC Note:** Because `pack.sp` and `pack.bi` in the prebuilt v0.1 artifacts were distilled offline using `naver/splade-v3` (`CC-BY-NC-SA 4.0`), commercial deployments requiring purely permissive/CC-BY provenance should review that upstream license, strip `sp`/`bi` in one command via `mise run pack:strip-nc` (`bun pipeline/distill_pack.mjs --strip-nc`), or re-distill those fields with an Apache-2.0 sparse teacher.
