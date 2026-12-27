#!/usr/bin/env bun
/**
 * ABBA-interleaved microbenchmark comparing:
 *   - Blood 0-import WASM (`urim_search_o3.wasm` & `urim_search_optz.wasm`) over zero-copy ILGX
 *   - Rust WASM (`packages/js/urim_wasm.wasm`) over `UrimBundleV1`
 *   - Blood Native ARM64 CLI (`urim_blood bench`)
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createSearch } from "../../packages/js/index.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BUILD_DIR = path.join(ROOT, "blood/build");
const ilgxBytes = fs.readFileSync(path.join(BUILD_DIR, "urim_v10.ilgx"));
const queries = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/golden-vectors.json"), "utf8")).cases.map((c) => c.query);

function loadBloodWasm(file) {
  const bytes = fs.readFileSync(path.join(BUILD_DIR, file));
  const t0 = performance.now();
  const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
  const ex = instance.exports;
  if (typeof ex.__wasm_call_ctors === "function") ex.__wasm_call_ctors();
  const snapPtr = ex.blood_alloc(ilgxBytes.length, 16);
  new Uint8Array(ex.memory.buffer, snapPtr, ilgxBytes.length).set(ilgxBytes);
  const initMs = performance.now() - t0;
  const qPtr = ex.blood_alloc(1024, 8);
  const trPtr = ex.blood_alloc(32, 8);
  const outPtr = ex.blood_alloc(262_144, 8);
  const enc = new TextEncoder();
  const trb = enc.encode("BSB");
  new Uint8Array(ex.memory.buffer, trPtr, trb.length).set(trb);
  return {
    name: file,
    kb: bytes.length / 1024,
    initMs,
    ramMb: ex.memory.buffer.byteLength / (1024 * 1024),
    query(q) {
      const qb = enc.encode(q);
      new Uint8Array(ex.memory.buffer, qPtr, qb.length).set(qb);
      return Number(ex.urim_search(snapPtr, ilgxBytes.length, qPtr, qb.length, trPtr, trb.length, 10, 0, outPtr, 262_144));
    },
  };
}

const tRust0 = performance.now();
const rustUrim = await createSearch();
const rustInitMs = performance.now() - tRust0;

const bloodO3 = loadBloodWasm("urim_search_o3.wasm");
const bloodOptZ = loadBloodWasm("urim_search_optz.wasm");

// Warmup
for (const q of queries.slice(0, 10)) {
  rustUrim.query(q, { limit: 10 });
  bloodO3.query(q);
  bloodOptZ.query(q);
}

const rustTimes = [];
const o3Times = [];
const zTimes = [];
for (let round = 0; round < 4; round++) {
  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    const order = round % 2 === 0 ? ["r", "o", "z"] : ["z", "o", "r"];
    for (const k of order) {
      const t0 = performance.now();
      if (k === "r") rustUrim.query(q, { limit: 10 });
      else if (k === "o") bloodO3.query(q);
      else bloodOptZ.query(q);
      const dt = performance.now() - t0;
      if (k === "r") rustTimes.push(dt);
      else if (k === "o") o3Times.push(dt);
      else zTimes.push(dt);
    }
  }
}

const stat = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return {
    p50: s[Math.floor(s.length * 0.5)].toFixed(3),
    p95: s[Math.floor(s.length * 0.95)].toFixed(3),
  };
};

const rustWasmKb = fs.statSync(path.join(ROOT, "packages/js/urim_wasm.wasm")).size / 1024;
console.log(`Rust WASM (${rustWasmKb.toFixed(1)} KB)          : cold=${rustInitMs.toFixed(1)}ms | p50=${stat(rustTimes).p50}ms | p95=${stat(rustTimes).p95}ms`);
console.log(`Blood WASM opt3 (${bloodO3.kb.toFixed(1)} KB) : cold=${bloodO3.initMs.toFixed(1)}ms | p50=${stat(o3Times).p50}ms | p95=${stat(o3Times).p95}ms | linearRAM=${bloodO3.ramMb.toFixed(1)}MB`);
console.log(`Blood WASM optz (${bloodOptZ.kb.toFixed(1)} KB) : cold=${bloodOptZ.initMs.toFixed(1)}ms | p50=${stat(zTimes).p50}ms | p95=${stat(zTimes).p95}ms | linearRAM=${bloodOptZ.ramMb.toFixed(1)}MB`);

const native = spawnSync(path.join(BUILD_DIR, "urim_blood"), ["bench", path.join(BUILD_DIR, "urim_v10.ilgx")], { encoding: "utf8" });
if (native.stdout) process.stdout.write("Blood Native ARM64            : " + native.stdout.trim() + "\n");
