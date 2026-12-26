# Third-Party Notices & Data Provenance

`urim-search` source code (`crates/`, `packages/`, `pipeline/`, `bench/`, `scripts/`) is licensed under the **MIT License** ([LICENSE](./LICENSE)).

The prebuilt search artifacts (`data/search-pack.json.br`, `data/urim-bundle.urim.br`, `data/urim-bundle.urim.gz`) are compiled strictly from openly redistributable, commercially usable public-domain, CC0, and CC-BY datasets:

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

## 5. Offline Distillation Signals
- `SearchPackV3` contains **zero** third-party copyrighted article text, commentary prose, or raw proprietary model dumps. Offline distillation produces only compact quantized weights (`u8` / `u16` postings, 1-byte/verse `cg` risk & speaker flags, and short biblical concept stems) derived from the open sources above and verifiable via `pipeline/`.
