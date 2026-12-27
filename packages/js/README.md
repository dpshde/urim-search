# `urim-search` (JavaScript / TypeScript)

Offline, portable, zero-ML deterministic Scripture search engine powered by Rust + WebAssembly (`urim_wasm.wasm`) and a pre-aligned CC0 BSB + Public Domain KJV + `SearchPackV3` bundle.

## Install

```bash
npm install urim-search
# or: bun add urim-search
```

## 3-Line Quick Start

```ts
import { createSearch } from "urim-search";

const urim = await createSearch();
const res = urim.query("is it a sin to play the lottery", { limit: 5 });

for (const hit of res.results) {
  console.log(`${hit.ref} (${hit.score.toFixed(2)}): ${hit.text}`);
}
```

## Glass-Box Explanation (`explain`)

```ts
const trace = urim.explain("should a suffering person curse god and die");
console.log(trace.evaluativeQuestion, trace.confidenceBand, trace.results[0].contextGuard);
```

## Bring Your Own Corpus (`createSearchFromPack`)

If your app already ships BSB/KJV verse rows (for example, Interleaf or `route.bible`), load only the compact 1.45 MB `SearchPackV3`:

```ts
import { createSearchFromPack } from "urim-search";

// Node 20.6+ / Bun / Deno (resolves package subpath exports + node:zlib brotli)
const urim = await createSearchFromPack({
  corpus: myCorpusTsv,
  pack: import.meta.resolve("urim-search/pack"),
});
```

In browsers and Cloudflare Workers, serve `search-pack.json.br` with `Content-Encoding: br` (so `fetch()` decompresses it at the HTTP layer) and pass the URL or fetched `Response`:

```ts
const urim = await createSearchFromPack({
  corpus: myCorpusTsv,
  pack: await fetch("/assets/search-pack.json"),
});
```

Works in Node 18+, Bun, Deno, browsers, and Cloudflare Workers with zero runtime npm dependencies.
See the [main repository README](https://github.com/dpshde/urim-search#readme) for architecture, benchmarks, and distillation docs.
