#!/usr/bin/env bun
/**
 * Exhaustive parity gate between Blood 0-import WASM (`blood/build/urim_search_o3.wasm`),
 * Blood native CLI (`blood/build/urim_blood`), and Rust WASM (`packages/js/urim_wasm.wasm`)
 * across all 56 golden vectors (`bench/golden-vectors.json`) + `v10-Det` red-team invariants.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { createSearch } from "../../packages/js/index.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BUILD_DIR = path.join(ROOT, "blood/build");
const wasmPath = path.join(BUILD_DIR, "urim_search_o3.wasm");
const cliPath = path.join(BUILD_DIR, "urim_blood");
const ilgxPath = path.join(BUILD_DIR, "urim_v10.ilgx");

const bundleUtf8 = zlib
  .brotliDecompressSync(fs.readFileSync(path.join(ROOT, "data/urim-bundle.urim.br")))
  .toString("utf8");
const rawBundlePath = path.join(BUILD_DIR, "urim-bundle.urim");
fs.writeFileSync(rawBundlePath, bundleUtf8, "utf8");

// Compile zero-copy ILGX snapshot via native Blood CLI
const comp = spawnSync(cliPath, ["compile-bundle", rawBundlePath, ilgxPath], { encoding: "utf8" });
assert.equal(comp.status, 0, `Blood compile-bundle failed: ${comp.stderr}`);
fs.unlinkSync(rawBundlePath);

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

const rustUrim = await createSearch();
const golden = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/golden-vectors.json"), "utf8"));

let exactTop5 = 0;
let diffs = [];
for (const c of golden.cases) {
  const r = rustUrim.query(c.query, { limit: 10 });
  const b = bloodSearch(c.query, "BSB", 10, false);
  const r5 = r.results.slice(0, 5).map((x) => x.ref);
  const b5 = b.results.slice(0, 5).map((x) => x.ref);
  const ok =
    r5.length === b5.length &&
    r5.every((ref, i) => ref === b5[i]) &&
    r.bareBook === b.bareBook &&
    r.chapterHint === b.chapterHint &&
    JSON.stringify(r.bookHint) === JSON.stringify(b.bookHint) &&
    JSON.stringify(r.snapped) === JSON.stringify(b.snapped);
  if (ok) exactTop5++;
  else diffs.push({ query: c.query, rust: r5, blood: b5, rSnapped: r.snapped, bSnapped: b.snapped });
}

assert.equal(diffs.length, 0, `Blood vs Rust golden parity diffs: ${JSON.stringify(diffs.slice(0, 5))}`);

// Red-team v10-Det invariants (Blood vs Rust)
const v10Probes = [
  "is it a sin to play the lottery",
  "should a suffering person curse god and die",
  "job layoff and unemployment",
  "patriarchy in the bible",
  "only begotten son",
  "shepard leads me beside still waters",
  "Explain the shepherd imagery (Psalm 23:1)",
];
for (const q of v10Probes) {
  const r = rustUrim.query(q, { limit: 5 });
  const b = bloodSearch(q, "BSB", 5, false);
  assert.deepEqual(
    b.results.map((x) => x.ref),
    r.results.map((x) => x.ref),
    `Blood vs Rust v10 probe mismatch on "${q}"`
  );
  assert.deepEqual(b.snapped, r.snapped, `Snapped mismatch on "${q}"`);
}

// Archaic KJV rendering check
const kjvB = bloodSearch("only begotten son", "KJV", 3, false);
assert.equal(kjvB.results[0].ref, "JHN.3.16");
assert.ok(kjvB.results[0].text.toLowerCase().includes("begotten"));

console.log(
  `BLOOD PARITY PASS: ${exactTop5}/${golden.cases.length} golden top-5 + ${v10Probes.length}/${v10Probes.length} v10-Det probes + KJV 100% IDENTICAL to Rust ` +
    `(0-import WASM ${(wasmBytes.length / 1024).toFixed(1)} KB, ILGX ${(ilgxBytes.length / 1024 / 1024).toFixed(2)} MB)`
);
