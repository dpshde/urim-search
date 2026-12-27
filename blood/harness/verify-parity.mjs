#!/usr/bin/env bun
/**
 * Exhaustive parity gate for Blood 0-import WASM (`blood/build/urim_search_*.wasm`)
 * and Blood native CLI (`blood/build/urim_blood`) across all 56 golden vectors
 * (`bench/golden-vectors.json`) + `v10-Det` red-team invariants + KJV rendering.
 *
 * Modes:
 *   Default         : Compares live Blood WASM against Rust WASM (`packages/js/urim_wasm.wasm`)
 *   --golden-only   : Compares Blood WASM directly against `bench/golden-vectors.json` + pinned
 *                     `v10-Det` invariants (zero Rust toolchain / Cargo build required — ideal for parallel CI)
 *   --wasm <path>   : Override Blood WASM path (default: `blood/build/urim_search_o3.wasm`)
 *   --force-ilgx    : Rebuild `blood/build/urim_v10.ilgx` even if already newer than bundle + CLI
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BUILD_DIR = path.join(ROOT, "blood/build");

function argVal(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

const goldenOnly = process.argv.includes("--golden-only");
const forceIlgx = process.argv.includes("--force-ilgx");
const wasmPath = path.resolve(ROOT, argVal("--wasm", path.join(BUILD_DIR, "urim_search_o3.wasm")));
const cliPath = path.join(BUILD_DIR, "urim_blood");
const bundleBrPath = path.join(ROOT, "data/urim-bundle.urim.br");
const ilgxPath = path.join(BUILD_DIR, "urim_v10.ilgx");

// Compile zero-copy ILGX snapshot via native Blood CLI (cached when newer than bundle + CLI)
let needIlgx = forceIlgx || !fs.existsSync(ilgxPath);
if (!needIlgx) {
  const ilgxMtime = fs.statSync(ilgxPath).mtimeMs;
  const bundleMtime = fs.statSync(bundleBrPath).mtimeMs;
  const cliMtime = fs.statSync(cliPath).mtimeMs;
  if (ilgxMtime < bundleMtime || ilgxMtime < cliMtime) needIlgx = true;
}
if (needIlgx) {
  const bundleUtf8 = zlib.brotliDecompressSync(fs.readFileSync(bundleBrPath)).toString("utf8");
  const rawBundlePath = path.join(BUILD_DIR, "urim-bundle.urim");
  fs.writeFileSync(rawBundlePath, bundleUtf8, "utf8");
  try {
    const comp = spawnSync(cliPath, ["compile-bundle", rawBundlePath, ilgxPath], { encoding: "utf8" });
    assert.equal(comp.status, 0, `Blood compile-bundle failed: ${comp.stderr}`);
  } finally {
    if (fs.existsSync(rawBundlePath)) fs.unlinkSync(rawBundlePath);
  }
}

const ilgxBytes = fs.readFileSync(ilgxPath);
const wasmBytes = fs.readFileSync(wasmPath);
const wasmMod = new WebAssembly.Module(wasmBytes);
assert.equal(WebAssembly.Module.imports(wasmMod).length, 0, "Blood WASM must have 0 imports");

const instance = new WebAssembly.Instance(wasmMod, {});
const ex = instance.exports;
if (typeof ex.__wasm_call_ctors === "function") ex.__wasm_call_ctors();

const enc = new TextEncoder();
const dec = new TextDecoder();

const snapPtr = ex.blood_alloc(ilgxBytes.length, 16);
new Uint8Array(ex.memory.buffer, snapPtr, ilgxBytes.length).set(ilgxBytes);

const qBufPtr = ex.blood_alloc(1024, 8);
const trBufPtr = ex.blood_alloc(64, 8);
const outCap = 262_144;
const outPtr = ex.blood_alloc(outCap, 8);

function bloodSearch(query, translation = "BSB", limit = 10, ignoreBookHint = false) {
  const qb = enc.encode(query);
  const trb = enc.encode(translation);
  new Uint8Array(ex.memory.buffer, qBufPtr, qb.length).set(qb);
  new Uint8Array(ex.memory.buffer, trBufPtr, trb.length).set(trb);
  const n = Number(
    ex.urim_search(
      snapPtr,
      ilgxBytes.length,
      qBufPtr,
      qb.length,
      trBufPtr,
      trb.length,
      limit,
      ignoreBookHint ? 1 : 0,
      outPtr,
      outCap
    )
  );
  assert.ok(n > 0, `Blood urim_search failed (${n}) for "${query}"`);
  return JSON.parse(dec.decode(new Uint8Array(ex.memory.buffer, outPtr, n)));
}

let rustUrim = null;
if (!goldenOnly) {
  const rustWasm = path.join(ROOT, "packages/js/urim_wasm.wasm");
  if (!fs.existsSync(rustWasm)) {
    throw new Error(
      `Missing ${path.relative(ROOT, rustWasm)}. Run "mise run sync" first, or pass --golden-only.`
    );
  }
  const { createSearch } = await import("../../packages/js/index.js");
  rustUrim = await createSearch();
}

const golden = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/golden-vectors.json"), "utf8"));

let exactTop5 = 0;
let diffs = [];
for (const c of golden.cases) {
  const b = bloodSearch(c.query, "BSB", 10, false);
  const b5 = b.results.slice(0, 5).map((x) => x.ref);
  let expTop5, expBareBook, expChapterHint, expBookHint, expSnapped;
  if (rustUrim) {
    const r = rustUrim.query(c.query, { limit: 10 });
    expTop5 = r.results.slice(0, 5).map((x) => x.ref);
    expBareBook = r.bareBook;
    expChapterHint = r.chapterHint;
    expBookHint = r.bookHint;
    expSnapped = r.snapped;
  } else {
    expTop5 = c.top5;
    expBareBook = c.bareBook;
    expChapterHint = c.chapterHint;
    expBookHint = c.bookHint;
    expSnapped = c.snapped;
  }
  const ok =
    expTop5.length === b5.length &&
    expTop5.every((ref, i) => ref === b5[i]) &&
    expBareBook === b.bareBook &&
    expChapterHint === b.chapterHint &&
    JSON.stringify(expBookHint) === JSON.stringify(b.bookHint) &&
    JSON.stringify(expSnapped) === JSON.stringify(b.snapped);
  if (ok) exactTop5++;
  else diffs.push({ query: c.query, expected: expTop5, blood: b5, expSnapped, bSnapped: b.snapped });
}

assert.equal(diffs.length, 0, `Blood parity diffs: ${JSON.stringify(diffs.slice(0, 5))}`);

// Red-team v10-Det invariants (exact match vs live Rust or pinned Rust v10-Det non-NC expectations)
const v10Probes = [
  {
    q: "is it a sin to play the lottery",
    top5: ["1TI.6.10", "PRO.13.11", "1TI.6.9", "1SA.16.16", "1SA.16.18"],
    snapped: [],
    bookHint: null,
  },
  {
    q: "should a suffering person curse god and die",
    top5: ["ROM.5.3", "EZK.18.20", "1PE.3.18", "DEU.28.1", "2CO.1.3"],
    snapped: [],
    bookHint: null,
  },
  {
    q: "job layoff and unemployment",
    top5: ["MAT.6.25", "MAT.6.26", "MAT.6.33", "LUK.12.24", "MAT.6.28"],
    snapped: [],
    bookHint: null,
  },
  {
    q: "patriarchy in the bible",
    top5: ["EPH.5.23", "EPH.5.24", "EPH.5.22", "EPH.5.25", "EPH.5.21"],
    snapped: [],
    bookHint: null,
  },
  {
    q: "only begotten son",
    top5: ["JHN.3.16", "1JN.4.9", "JHN.1.18", "JHN.1.14", "HEB.11.17"],
    snapped: [],
    bookHint: null,
  },
  {
    q: "shepard leads me beside still waters",
    top5: ["PSA.23.2", "REV.7.17", "PSA.23.3", "PSA.23.1", "JOS.3.16"],
    snapped: ["shepard->shepherd"],
    bookHint: null,
  },
  {
    q: "Explain the shepherd imagery (Psalm 23:1)",
    top5: ["PSA.23.1", "JHN.10.14", "JHN.10.11", "PSA.23.2", "PSA.23.4"],
    snapped: [],
    bookHint: ["PSA"],
  },
];
for (const probe of v10Probes) {
  const b = bloodSearch(probe.q, "BSB", 5, false);
  const expTop5 = rustUrim ? rustUrim.query(probe.q, { limit: 5 }).results.map((x) => x.ref) : probe.top5;
  const expSnapped = rustUrim ? rustUrim.query(probe.q, { limit: 5 }).snapped : probe.snapped;
  const expBookHint = rustUrim ? rustUrim.query(probe.q, { limit: 5 }).bookHint : probe.bookHint;
  assert.deepEqual(b.results.map((x) => x.ref), expTop5, `Blood v10 probe top-5 mismatch on "${probe.q}"`);
  assert.deepEqual(b.snapped, expSnapped, `Snapped mismatch on "${probe.q}"`);
  assert.deepEqual(b.bookHint, expBookHint, `bookHint mismatch on "${probe.q}"`);
}

// Archaic KJV rendering check
const kjvB = bloodSearch("only begotten son", "KJV", 3, false);
assert.equal(kjvB.results[0].ref, "JHN.3.16");
assert.ok(kjvB.results[0].text.toLowerCase().includes("begotten"));

const modeLabel = goldenOnly ? "golden-vectors" : "live Rust WASM";
console.log(
  `BLOOD PARITY PASS (${modeLabel}): ${exactTop5}/${golden.cases.length} golden top-5 + ${v10Probes.length}/${v10Probes.length} v10-Det probes + KJV 100% IDENTICAL ` +
    `(0-import WASM ${(wasmBytes.length / 1024).toFixed(1)} KB, ILGX ${(ilgxBytes.length / 1024 / 1024).toFixed(2)} MB)`
);
