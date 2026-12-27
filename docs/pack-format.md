# Wire Format Specification: `SearchPackV3` & `UrimBundleV1`

Both `urim-search` data artifacts are **plain UTF-8** when decompressed, human-inspectable, and deterministic. No proprietary binary ASTs, protobuf codegen, or platform-endian hazards are required to read or construct them.

---

## 1. `UrimBundleV1` (`data/urim-bundle.urim.{br,gz}`)

`UrimBundleV1` eliminates manual verse-alignment bugs by packaging verbatim BSB (CC0) + KJV (PD) verse rows and `SearchPackV3` in a single length-framed UTF-8 envelope:

```text
URIM1
{"format":"urim-bundle-v1","version":"0.1.0","packVersion":3,"verseCount":31086,"translations":["BSB","KJV"],"corpusBytes":8110359,"packBytes":5251660,"packSha256":"b6f96dfa..."}
GEN.1.1	In the beginning God created the heavens and the earth.	In the beginning God created the heaven and the earth.
GEN.1.2	Now the earth was formless and void...	And the earth was without form, and void...
... (exact `corpusBytes` UTF-8 bytes) ...
{"v":3,"n":31086,"pop":"...","prom":"...","cg":"...", ...}
```

### Parsing Contract (`crates/urim-search/src/corpus.rs`)
1. Line 1 MUST equal `"URIM1"`.
2. Line 2 MUST be a single-line JSON object containing `format == "urim-bundle-v1"`, `verseCount`, `corpusBytes`, `packBytes`, and `packSha256`.
3. Immediately following line 2's `\n` are exact `corpusBytes` UTF-8 bytes of canonical `REF\tBSB[\tKJV]` TSV rows (zero JSON escaping overhead, zero-copy sliceable in Rust).
4. Following one `\n` separator are exact `packBytes` UTF-8 bytes of the canonical `SearchPackV3` JSON.
5. Loaders MUST verify `parsed_verses.len() == header.verseCount == pack.n` and reject mismatched bundles loudly.

### Canonical & Derived Sizes (`31,086` verses, `v0.2.0` 100% Permissive)
- `data/urim-bundle.urim.br` (Brotli-11, **sole committed canonical data file in git**): **`2,520.7 KiB`** (`2.46 MiB`)
- `data/urim-bundle.urim.gz` (Gzip-9, derived via `mise run data:derive` & published on GitHub Releases / npm / PyPI for universal browser `DecompressionStream("gzip")` + Python stdlib `gzip`): **`~3,365 KiB`** (`~3.29 MiB`, byte-identical decompressed)
- Raw uncompressed `urim-bundle.urim` (unpacked on demand into gitignored `pipeline/work/` via `mise run data:unpack`): `11,094.5 KiB` (`11,360,796` bytes; `data/checksums.sha256`)

---

## 2. `SearchPackV3` (`search-pack.json.br`)

For hosts that already ship their own canonical BSB/KJV text (e.g., Interleaf, `route.bible`), `search-pack.json.br` (`798.0 KiB` Brotli-11, derived deterministically from `data/urim-bundle.urim.br` via `mise run data:derive` and published on GitHub Releases & npm as `urim-search/pack`) stores only the distilled search signals keyed to canonical verse indices `0..31085`.

| Field | Type | Description |
|---|---|---|
| `v` | `u8` | Schema version (`3`) |
| `n` | `usize` | Exact canonical verse count (`31086`) |
| `pop` | base64 (`n` bytes) | Canonical verse salience / popularity (`0..255`) |
| `prom` | base64 (`n` bytes, optional) | Prominence tier (`0..5`, mapped to `PROM_MULT`) |
| `cg` | base64 (`n` bytes, optional) | **Context Guard:** bit 0 = `badSpeaker` flag, bits 1–7 = quantized `trapRisk` (`0..127`) |
| `syn` | `string[][]` (optional) | Synonym groups merged with engine defaults (includes cross-translation Hebrew/Greek verb bridges) |
| `gold` | `[idx, "terms"][]` | High-precision canonical anchor annotations |
| `topics` | `[label, [idx, w, ...]][]` | Demand-denoised OpenBible topics & systematic OOV concept postings (`w` in `0..255`) |
| `core` | `[idx, "topics", "questions"][]` | Distilled pastoral question & topic templates |
| `sp` | `[stem, [idx, w, ...]][]` | Offline stem-aligned `SPLADE++` sparse unigram postings (`w` in `0..255`) |
| `bi` | `["a b", [idx, w, ...]][]` | Offline unordered window-2 concept pair postings |
| `xr` | `[src_idx, [dst_idx, w, ...]][]` | Typed Echo cross-reference propagation edges |

### Alignment Guarantee
`ScriptureSearchEngine` maps each verse's canonical `REF` (`GEN.1.1`..`REV.22.21`) onto canonical canon order internally (`corpus_idx`), so even if a bring-your-own-corpus host loads books or shards out of order, positional `SearchPackV3` indices remain aligned as long as the same `n` canonical verses are present.
