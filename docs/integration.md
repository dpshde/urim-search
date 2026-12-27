# Integration Guide (`docs/integration.md`)

`urim-search` is designed to embed cleanly everywhere — from static browsers and Cloudflare Workers to native iOS apps, Go CLIs, and hybrid GPU search backends.

---

## 1. Browsers & Cloudflare Workers (Pre-Aligned Bundle)

For zero-setup web apps, pass the bundled WASM and `.urim.gz` URLs (browsers and Workers decompress gzip natively via Web Standards `DecompressionStream("gzip")`):

```ts
import { createSearch } from "urim-search";

const urim = await createSearch({
  wasm: "/assets/urim_wasm.wasm",
  bundle: "/assets/urim-bundle.urim.gz",
});
const { results, confidence } = urim.query("peace in anxiety", { limit: 8 });
```

**Cloudflare Workers tip:** Serve `data/urim-bundle.urim.br` with `Content-Encoding: br` (or bundle `urim_wasm.wasm` as a static `WebAssembly.Module` import) so the browser decompresses at the HTTP layer with zero JS decompression overhead.

---

## 2. Pack-Only Hosts (Interleaf, `route.bible`, Existing Bible Apps)

If your application already bundles verbatim BSB + KJV verse texts (such as [Interleaf](https://github.com/dpshde/interleaf) or `route.bible`), you do **not** need to ship duplicate Bible text inside `urim-bundle`. Consume only:
- Rust crate: `urim-search` (`ScriptureSearchEngine::build_from_flat(&verses, Some(&pack))`), or
- JS/WASM: `createSearchFromPack({ corpus, pack })` + `data/search-pack.json.br` (`1.45 MB`).

Keep `urim-search` as the single upstream source of truth: when a new `urim-search` release cuts, downstream apps pull the tagged `urim-search` crate + `data/search-pack.json.br` checksum together.

---

## 3. Native iOS / macOS / C / Go (C-FFI `crates/urim-ffi`)

Build `liburim_ffi` (`staticlib` + `cdylib`) and link against [`crates/urim-ffi/include/urim_search.h`](../crates/urim-ffi/include/urim_search.h). Use the opaque `UrimEngine *` handle API so multiple instances stay isolated and concurrent threads do not contend on a single global lock:

```c
UrimEngine *eng = urim_engine_new();

char *info = urim_engine_load_bundle(eng, bundle_utf8);
urim_free_string(info);

char *res = urim_engine_search(eng, "{\"query\":\"love your enemies\",\"limit\":5}");
/* parse JSON res ... */
urim_free_string(res);

urim_engine_free(eng);
```

Every `urim_*` symbol returning `char *` allocates a UTF-8 JSON string freed via `urim_free_string`. Go hosts can call either `cgo` (`liburim_ffi`) or zero-cgo `wazero` against `urim_wasm.wasm`.

---

## 4. Hybrid Offline + Dense Neural Reranking (Optional Server Tier)

On servers that have a GPU dense encoder (such as `Harrier-OSS-v1-0.6B`), combine `urim-search` (Top-50) with dense retrieval (Top-50) via Reciprocal Rank Fusion (`k = 60`, `0.55 × urim + 0.45 × dense`) — optionally gating dense invocation on `urim.confidence < 3.5` (QPP-NQC) so `~65%` of straightforward queries finish locally in `0.15 ms` while zero-overlap paraphrases and unlisted modern slang automatically escalate to dense retrieval!
