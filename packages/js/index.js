/**
 * urim-search — Zero-dependency, offline, deterministic Scripture search engine
 * for Node, Bun, Deno, browsers, and Cloudflare Workers.
 *
 * Powered by a single-source `#![forbid(unsafe_code)]` Rust core compiled to WASM
 * (`urim_wasm.wasm`) plus a pre-aligned CC0 BSB + Public Domain KJV + SearchPackV3 bundle.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

async function readResourceBytes(input, label) {
  const raw = toBytes(input);
  if (raw) return raw;
  if (typeof input === "string" && input.startsWith("URIM1\n")) {
    return enc.encode(input);
  }
  if (typeof Response !== "undefined" && input instanceof Response) {
    return new Uint8Array(await input.arrayBuffer());
  }
  const url = input instanceof URL ? input : new URL(String(input), import.meta.url);
  if (url.protocol === "file:") {
    const fsSpecifier = "node:" + "fs/promises";
    const fs = await import(/* @vite-ignore */ fsSpecifier);
    return new Uint8Array(await fs.readFile(url));
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`urim-search: failed to fetch ${label} (${res.status} ${url})`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function decompressText(bytes) {
  // Uncompressed URIM1 bundle or raw UTF-8 JSON/TSV
  if (
    (bytes.length >= 6 &&
      bytes[0] === 0x55 &&
      bytes[1] === 0x52 &&
      bytes[2] === 0x49 &&
      bytes[3] === 0x4d &&
      bytes[4] === 0x31) ||
    (bytes.length >= 1 && bytes[0] === 0x7b)
  ) {
    return dec.decode(bytes);
  }

  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

  // Prefer native node:zlib when running in Node / Bun / Deno node-compat
  if (typeof process !== "undefined" && process.versions?.node) {
    const zlibSpecifier = "node:" + "zlib";
    const zlib = await import(/* @vite-ignore */ zlibSpecifier);
    const out = isGzip ? zlib.gunzipSync(bytes) : zlib.brotliDecompressSync(bytes);
    return dec.decode(out);
  }

  // Web Standards DecompressionStream (browsers & Cloudflare Workers)
  if (typeof DecompressionStream !== "undefined") {
    if (isGzip) {
      const ds = new DecompressionStream("gzip");
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const buf = await new Response(stream).arrayBuffer();
      return dec.decode(buf);
    }
    throw new Error(
      "urim-search: Web DecompressionStream supports gzip only (not raw .br). " +
        "In browsers/Workers, pass a .gz bundle, an uncompressed UTF-8 string/JSON, " +
        "or serve .br with HTTP Content-Encoding: br so fetch() decompresses it."
    );
  }

  throw new Error(
    "urim-search: runtime lacks gzip/brotli decompression; pass an uncompressed URIM1 string or Uint8Array."
  );
}

async function instantiateWasm(input) {
  if (input instanceof WebAssembly.Instance) return input;
  if (input instanceof WebAssembly.Module) return new WebAssembly.Instance(input, {});
  const raw = toBytes(input);
  if (raw) {
    const { instance } = await WebAssembly.instantiate(raw, {});
    return instance;
  }
  if (typeof Response !== "undefined" && input instanceof Response) {
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        const { instance } = await WebAssembly.instantiateStreaming(input.clone(), {});
        return instance;
      } catch {
        // Fallback when server omits application/wasm Content-Type
      }
    }
    const { instance } = await WebAssembly.instantiate(await input.arrayBuffer(), {});
    return instance;
  }
  const url = input instanceof URL ? input : new URL(String(input), import.meta.url);
  if (url.protocol === "file:") {
    const fsSpecifier = "node:" + "fs/promises";
    const fs = await import(/* @vite-ignore */ fsSpecifier);
    const bytes = await fs.readFile(url);
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return instance;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`urim-search: failed to fetch urim_wasm.wasm (${res.status})`);
  return instantiateWasm(res);
}

function serializeCorpusInput(tsvOrVerses) {
  if (typeof tsvOrVerses === "string") return tsvOrVerses;
  const rows = Array.isArray(tsvOrVerses)
    ? tsvOrVerses
    : tsvOrVerses && typeof tsvOrVerses === "object" && Array.isArray(tsvOrVerses.verses)
      ? tsvOrVerses.verses
      : null;
  if (!rows) return "";
  const clean = (s) => String(s ?? "").replace(/[\t\r\n]+/g, " ");
  const lines = [];
  for (const row of rows) {
    if (!row) continue;
    if (Array.isArray(row)) {
      if (!row[0]) continue;
      lines.push(`${clean(row[0])}\t${clean(row[1])}\t${clean(row[2])}`);
    } else if (typeof row === "object" && row.ref) {
      const bsb = typeof row.text === "string" ? row.text : (row.bsb ?? "");
      const kjv = row.kjv ?? "";
      lines.push(`${clean(row.ref)}\t${clean(bsb)}\t${clean(kjv)}`);
    }
  }
  return lines.join("\n");
}

function wrapInstance(instance) {
  const ex = instance.exports;

  function call(fnName, input = "") {
    const bytes = enc.encode(String(input ?? ""));
    const inPtr = bytes.length > 0 ? ex.alloc(bytes.length) : 0;
    if (bytes.length > 0 && inPtr === 0) {
      throw new Error(`urim-search: WASM allocation failed (${bytes.length} bytes)`);
    }
    let outPtr = 0;
    let outLen = 0;
    try {
      if (bytes.length > 0) {
        new Uint8Array(ex.memory.buffer, inPtr, bytes.length).set(bytes);
      }
      outPtr = ex[fnName](inPtr, bytes.length);
      outLen = ex.last_result_len();
    } finally {
      if (bytes.length > 0) ex.dealloc(inPtr, bytes.length);
    }
    if (outPtr === 0 || outLen === 0) return "";
    try {
      return dec.decode(new Uint8Array(ex.memory.buffer, outPtr, outLen));
    } finally {
      ex.dealloc(outPtr, outLen);
    }
  }

  function query(text, options = {}) {
    const req = {
      query: String(text ?? ""),
      translation: options.translation ?? "BSB",
      limit: options.limit ?? 10,
      ignoreBookHint: Boolean(options.ignoreBookHint),
    };
    return JSON.parse(call("urim_search", JSON.stringify(req)));
  }

  function explain(text, options = {}) {
    const req = {
      query: String(text ?? ""),
      translation: options.translation ?? "BSB",
      limit: options.limit ?? 5,
      ignoreBookHint: Boolean(options.ignoreBookHint),
    };
    return JSON.parse(call("urim_explain", JSON.stringify(req)));
  }

  function info() {
    return JSON.parse(call("urim_info", ""));
  }

  function books() {
    return JSON.parse(call("urim_books", ""));
  }

  function loadBundleText(bundleUtf8) {
    let rawRes;
    if (typeof ex.urim_load_bundle_take === "function") {
      const bytes = enc.encode(String(bundleUtf8 ?? ""));
      const inPtr = bytes.length > 0 ? ex.alloc(bytes.length) : 0;
      if (bytes.length > 0 && inPtr === 0) {
        throw new Error(`urim-search: WASM allocation failed (${bytes.length} bytes)`);
      }
      if (bytes.length > 0) {
        new Uint8Array(ex.memory.buffer, inPtr, bytes.length).set(bytes);
      }
      // `urim_load_bundle_take` frees `inPtr` before index build so peak WASM RAM stays low.
      const outPtr = ex.urim_load_bundle_take(inPtr, bytes.length);
      const outLen = ex.last_result_len();
      if (outPtr === 0 || outLen === 0) {
        rawRes = "";
      } else {
        try {
          rawRes = dec.decode(new Uint8Array(ex.memory.buffer, outPtr, outLen));
        } finally {
          ex.dealloc(outPtr, outLen);
        }
      }
    } else {
      rawRes = call("urim_load_bundle", bundleUtf8);
    }
    const res = JSON.parse(rawRes);
    if (!res.ok) throw new Error(res.error || "Failed to load URIM bundle");
    return res;
  }

  function loadCorpus(tsvOrVerses) {
    const res = JSON.parse(call("urim_load_corpus", serializeCorpusInput(tsvOrVerses)));
    if (!res.ok) throw new Error(res.error || "Failed to load corpus");
    return res;
  }

  function loadPack(packJsonOrObj) {
    const raw = typeof packJsonOrObj === "string" ? packJsonOrObj : JSON.stringify(packJsonOrObj);
    const res = JSON.parse(call("urim_load_pack", raw));
    if (!res.ok) throw new Error(res.error || "Failed to load search pack");
    return res;
  }

  return {
    query,
    search: query,
    explain,
    info,
    books,
    loadBundleText,
    loadCorpus,
    loadPack,
  };
}

/**
 * Creates a ready-to-query offline `urim-search` engine backed by the bundled
 * WASM binary and pre-aligned BSB (CC0) + KJV (PD) + SearchPackV3 bundle.
 */
export async function createSearch(options = {}) {
  const wasmSrc = options.wasm ?? new URL("./urim_wasm.wasm", import.meta.url);
  const bundleSrc = options.bundle ?? new URL("./urim-bundle.urim.gz", import.meta.url);
  const [instance, bundleBytes] = await Promise.all([
    instantiateWasm(wasmSrc),
    readResourceBytes(bundleSrc, "urim-bundle.urim.gz"),
  ]);
  const engine = wrapInstance(instance);
  const bundleUtf8 = await decompressText(bundleBytes);
  engine.loadBundleText(bundleUtf8);
  return engine;
}

/**
 * Advanced constructor for hosts (such as Interleaf or route.bible) that already
 * bundle BSB/KJV verses separately and only need the compact 798 KB `SearchPackV3`.
 */
export async function createSearchFromPack({ corpus, pack, wasm } = {}) {
  const wasmSrc = wasm ?? new URL("./urim_wasm.wasm", import.meta.url);
  const instance = await instantiateWasm(wasmSrc);
  const engine = wrapInstance(instance);
  if (corpus) {
    engine.loadCorpus(corpus);
  }
  if (pack) {
    if (typeof pack === "string" && pack.trim().startsWith("{")) {
      engine.loadPack(pack);
    } else if (pack && typeof pack === "object" && "v" in pack && "n" in pack) {
      engine.loadPack(pack);
    } else {
      const bytes = await readResourceBytes(pack, "search-pack");
      engine.loadPack(await decompressText(bytes));
    }
  }
  if (corpus) {
    // Eagerly compile WAND index during async initialization so the caller's first
    // synchronous `.query()` never pays cold index-build latency on a UI thread.
    engine.query("love", { limit: 1 });
  }
  return engine;
}
